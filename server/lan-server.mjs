import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const CACHE_DIR = path.join(ROOT_DIR, '.cache');
const PORT = Number(process.env.PORT || 4000);

fs.mkdirSync(CACHE_DIR, { recursive: true });

// Upstream resource pack & Republic of Glory MOD mirrors (cached locally on host, never committed to git!)
const CACHE_SOURCES = {
  'full-pack.7z': [
    'https://download.ra2web.com/full-pack.7z',
  ],
  'gonghui.zip': [
    'https://mod.btfs.cn/mod/gonghui-20260220-3.zip',
  ],
};

const activeDownloads = new Map();

// ============================================================
// SMART LAN IP DETECTION & PHYSICAL NIC RANKING
// Filters out APIPA (169.254.x.x), Clash/TUN fake-IP (198.18.x.x),
// and ranks physical Wi-Fi / Ethernet NICs ahead of WSL/VPN/Docker/VM.
// ============================================================
const VIRTUAL_IFACE_RE = /wsl|vethernet|hyper-v|vmware|vmnet|virtualbox|vbox|docker|br-|veth|clash|mihomo|meta|sing-box|nekoray|v2ray|tun|utun|tap|wireguard|\bwg\d*|tailscale|zerotier|hamachi|radmin|npcap|loopback|bluetooth|蓝牙|awdl|llw|bridge|isatap|teredo/i;
const PHYSICAL_IFACE_RE = /wi-?fi|wlan|ethernet|以太网|本地连接|^en0$|^en1$|^eth\d|^wlp|^enp/i;

function isIgnoredIpv4(ip) {
  if (!ip || ip === '0.0.0.0') return true;
  if (ip.startsWith('127.')) return true;
  if (ip.startsWith('169.254.')) return true; // APIPA link-local
  if (ip.startsWith('198.18.') || ip.startsWith('198.19.')) return true; // Clash / TUN fake-IP benchmark block
  return false;
}

function classifyLanEndpoint(ifaceName, ip) {
  const virtualByName = VIRTUAL_IFACE_RE.test(ifaceName);
  const physicalByName = !virtualByName && PHYSICAL_IFACE_RE.test(ifaceName);

  const octets = ip.split('.').map(Number);
  const is192168 = octets[0] === 192 && octets[1] === 168;
  const is10 = octets[0] === 10;
  const is172Priv = octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31;
  const isCgnat = octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127; // Tailscale / CGNAT
  const isVboxSubnet = is192168 && octets[2] === 56;
  const isWindowsIcs = is192168 && octets[2] === 137;

  const isVirtual = virtualByName || isCgnat || isVboxSubnet;

  let score = 0;
  if (physicalByName) score += 120;
  if (isVirtual) score -= 200;
  if (is192168 && !isVboxSubnet && !isWindowsIcs) score += 35;
  else if (is10) score += 30;
  else if (is172Priv) score += isVirtual ? 5 : 20;
  else if (isWindowsIcs) score += 5;

  // Prefer WLAN/Wi-Fi/Ethernet slight tiebreak
  if (/wi-?fi|wlan|^en0$/i.test(ifaceName) && !isVirtual) score += 8;
  if (/ethernet|以太网|本地连接/i.test(ifaceName) && !isVirtual) score += 10;

  return {
    ip,
    iface: ifaceName,
    url: `http://${ip}:${PORT}`,
    virtual: isVirtual,
    score,
  };
}

function getLanEndpoints() {
  const ifaces = os.networkInterfaces();
  const endpoints = [];
  const seen = new Set();

  for (const [ifaceName, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      const family = typeof info.family === 'number' ? (info.family === 4 ? 'IPv4' : 'IPv6') : info.family;
      if (family !== 'IPv4' || info.internal) continue;
      if (isIgnoredIpv4(info.address)) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      endpoints.push(classifyLanEndpoint(ifaceName, info.address));
    }
  }

  endpoints.sort((a, b) => b.score - a.score || a.ip.localeCompare(b.ip));

  if (endpoints.length === 0) {
    return [{
      ip: '127.0.0.1',
      iface: 'localhost',
      url: `http://localhost:${PORT}`,
      virtual: false,
      recommended: true,
    }];
  }

  return endpoints.map((ep, idx) => ({
    ip: ep.ip,
    iface: ep.iface,
    url: ep.url,
    virtual: ep.virtual,
    recommended: idx === 0 && !ep.virtual,
  }));
}

function getLanUrls() {
  const endpoints = getLanEndpoints();
  const physical = endpoints.filter((e) => !e.virtual);
  const ordered = physical.length > 0
    ? [...physical, ...endpoints.filter((e) => e.virtual)]
    : endpoints;
  return ordered.map((e) => e.url);
}

function isLocalhostRequest(req) {
  const host = String(req.headers.host || '').toLowerCase();
  const hostname = host.split(':')[0];
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function downloadFileWithRedirects(urlStr, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      urlStr,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (RedAlert2-RepublicOfGlory-LAN/2.1)',
        },
      },
      (resp) => {
        if (resp.statusCode && resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
          resp.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many redirects'));
            return;
          }
          const nextUrl = new URL(resp.headers.location, urlStr).toString();
          downloadFileWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (resp.statusCode !== 200) {
          resp.resume();
          reject(new Error(`HTTP ${resp.statusCode} fetching ${urlStr}`));
          return;
        }
        const tmpPath = `${destPath}.tmp`;
        const file = fs.createWriteStream(tmpPath);
        const total = Number(resp.headers['content-length'] || 0);
        let received = 0;
        let lastLogPct = -10;
        resp.on('data', (chunk) => {
          received += chunk.length;
          if (total > 0) {
            const pct = Math.floor((received / total) * 100);
            if (pct >= lastLogPct + 10) {
              lastLogPct = pct;
              console.log(`[Cache] Downloading ${path.basename(destPath)}: ${pct}% (${(received / 1048576).toFixed(1)} MB)`);
            }
          }
        });
        resp.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            try {
              fs.renameSync(tmpPath, destPath);
              console.log(`[Cache] Saved ${path.basename(destPath)} (${(received / 1048576).toFixed(2)} MB)`);
              resolve(destPath);
            } catch (e) {
              reject(e);
            }
          });
        });
        file.on('error', (err) => {
          fs.unlink(tmpPath, () => {});
          reject(err);
        });
      }
    );
    req.on('error', reject);
  });
}

async function ensureCachedFile(cacheKey) {
  const destPath = path.join(CACHE_DIR, cacheKey);
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    return destPath;
  }
  if (activeDownloads.has(cacheKey)) {
    return activeDownloads.get(cacheKey);
  }
  const urls = CACHE_SOURCES[cacheKey];
  if (!urls || urls.length === 0) {
    throw new Error(`Unknown cache resource: ${cacheKey}`);
  }
  const p = (async () => {
    let lastErr;
    for (const u of urls) {
      try {
        console.log(`[Cache] Fetching ${cacheKey} from ${u} ...`);
        return await downloadFileWithRedirects(u, destPath);
      } catch (e) {
        lastErr = e;
        console.warn(`[Cache] Failed ${u}: ${e.message}`);
      }
    }
    throw lastErr || new Error(`Failed to fetch ${cacheKey}`);
  })();
  activeDownloads.set(cacheKey, p);
  try {
    return await p;
  } finally {
    activeDownloads.delete(cacheKey);
  }
}

function getCacheControlForRequest(pathname, ext) {
  if (pathname.startsWith('/api/cache/')) {
    return 'public, max-age=86400';
  }
  if (pathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (pathname === '/' || ext === '.html' || pathname === '/config.ini') {
    return 'no-cache';
  }
  if (ext === '.wasm' || ext === '.mix' || ext === '.csf' || ext === '.7z' || ext === '.zip' || pathname.startsWith('/res/')) {
    return 'public, max-age=86400';
  }
  return 'public, max-age=3600';
}

function streamFileWithHeaders(req, res, filePath, contentType, pathname) {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const cacheControl = getCacheControlForRequest(pathname, ext);

  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  res.setHeader('Last-Modified', stat.mtime.toUTCString());

  if (req.headers['if-none-match'] === etag && !req.headers.range) {
    res.writeHead(304);
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? parseInt(match[2], 10) : stat.size - 1;
    if (start >= stat.size || end >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.ini': 'text/plain; charset=utf-8',
  '.csf': 'application/octet-stream',
  '.mix': 'application/octet-stream',
  '.7z': 'application/x-7z-compressed',
  '.zip': 'application/zip',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const ASSET_PATH_PREFIXES = ['/api/', '/cdn/', '/res/', '/assets/'];
const NON_SPA_EXTENSION_RE = /\.(js|mjs|css|json|map|mpr|yrm|mmx|mix|shp|vxl|hva|pal|csf|ini|wav|mp3|ogg|webm|png|jpg|jpeg|webp|gif|svg|ico|wasm|7z|zip|woff|woff2|ttf|txt)$/i;

// ============================================================
// ZERO-CONFIG LAN ROOM DISCOVERY, AUTO-SIGNALING & WS RELAY STATE
// ============================================================
const wsClients = new Map(); // clientId -> { id, ws, name, hostedRoomId, relayRoomId, peerId, isAlive }
const lanRooms = new Map();  // roomId -> { roomId, hostClientId, hostName, mapTitle, modeLabel, memberCount, maxPlayers, modName, updatedAt }
const relayRooms = new Map(); // roomId -> Map<peerId, { clientId, peer: { id, name } }>
let nextClientSeq = 1;

function sendWs(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getRoomListPayload() {
  return Array.from(lanRooms.values()).map((r) => ({
    roomId: r.roomId,
    hostName: r.hostName,
    mapTitle: r.mapTitle,
    modeLabel: r.modeLabel,
    memberCount: r.memberCount,
    maxPlayers: r.maxPlayers,
    modName: r.modName,
    relayReady: relayRooms.has(r.roomId),
  }));
}

function broadcastRooms() {
  const rooms = getRoomListPayload();
  const lanUrls = getLanUrls();
  const lanEndpoints = getLanEndpoints();
  for (const c of wsClients.values()) {
    sendWs(c.ws, { type: 'rooms_update', rooms, lanUrls, lanEndpoints });
  }
}

function getRelayPeerList(roomId) {
  const members = relayRooms.get(roomId);
  if (!members) return [];
  return Array.from(members.values()).map((entry) => ({ ...entry.peer }));
}

function leaveRelayRoom(client, reason = 'left') {
  const roomId = client.relayRoomId;
  const peerId = client.peerId;
  if (!roomId || !peerId) {
    client.relayRoomId = null;
    client.peerId = null;
    return;
  }
  const members = relayRooms.get(roomId);
  client.relayRoomId = null;
  client.peerId = null;
  if (!members) return;

  members.delete(peerId);
  if (members.size === 0) {
    relayRooms.delete(roomId);
  } else {
    const peerList = getRelayPeerList(roomId);
    for (const entry of members.values()) {
      const target = wsClients.get(entry.clientId);
      if (target) {
        sendWs(target.ws, {
          type: 'ws_peer_left',
          roomId,
          peerId,
          reason,
          peers: peerList,
        });
      }
    }
  }
}

// ============================================================
// HTTP SERVER (STATIC DIST + LOCAL ASSET CACHE + LAN INFO)
// ============================================================
const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // Only emit COOP/COEP on trustworthy origins (localhost/127.0.0.1);
  // plain HTTP LAN IPs ignore COOP/COEP and log noisy browser warnings.
  if (isLocalhostRequest(req)) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  }

  if (pathname === '/api/lan-info') {
    const lanEndpoints = getLanEndpoints();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(
      JSON.stringify({
        hostname: os.hostname(),
        port: PORT,
        requestHost: req.headers.host || `localhost:${PORT}`,
        lanUrls: getLanUrls(),
        lanEndpoints,
        rooms: getRoomListPayload(),
        cached: {
          fullPack: fs.existsSync(path.join(CACHE_DIR, 'full-pack.7z')),
          gonghui: fs.existsSync(path.join(CACHE_DIR, 'gonghui.zip')),
        },
      })
    );
    return;
  }

  // Local cached asset streaming (zero CORS + gigabit LAN sharing!)
  if (pathname.startsWith('/api/cache/')) {
    const key = pathname.slice('/api/cache/'.length);
    if (!CACHE_SOURCES[key]) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Unknown cache key');
      return;
    }
    try {
      const filePath = await ensureCachedFile(key);
      const ext = path.extname(filePath).toLowerCase();
      streamFileWithHeaders(req, res, filePath, MIME_TYPES[ext] || 'application/octet-stream', pathname);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Failed to download ${key}: ${err.message}`);
    }
    return;
  }

  // Safe local CORS proxy for optional mods
  if (pathname === '/api/proxy') {
    const target = parsedUrl.searchParams.get('url');
    if (!target || (!target.startsWith('https://') && !target.startsWith('http://'))) {
      res.writeHead(400);
      res.end('Invalid proxy url');
      return;
    }
    try {
      const targetUrl = new URL(target);
      const client = targetUrl.protocol === 'https:' ? https : http;
      client
        .get(target, (upstream) => {
          res.writeHead(upstream.statusCode || 200, {
            'Content-Type': upstream.headers['content-type'] || 'application/octet-stream',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'Access-Control-Allow-Origin': '*',
            ...(upstream.headers['content-length'] ? { 'Content-Length': upstream.headers['content-length'] } : {}),
          });
          upstream.pipe(res);
        })
        .on('error', (err) => {
          res.writeHead(502);
          res.end(err.message);
        });
    } catch (err) {
      res.writeHead(400);
      res.end(err.message);
    }
    return;
  }

  // Serve built static assets from dist/
  let filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const existsAsFile = fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory();
  if (!existsAsFile) {
    // CRITICAL: Never fall back to index.html (HTTP 200) for missing assets/maps/CDN/API files!
    const isAssetPath =
      ASSET_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
      NON_SPA_EXTENSION_RE.test(pathname);
    if (isAssetPath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(`Not Found: ${pathname}`);
      return;
    }
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>请先运行 npm run build 构建前端，再运行 npm start 启动服务。</h2>');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  streamFileWithHeaders(req, res, filePath, MIME_TYPES[ext] || 'application/octet-stream', pathname);
});

// ============================================================
// WEBSOCKET LAN SIGNALING + TRANSPARENT LAN RELAY SERVER (/ws/lan)
// ============================================================
const wss = new WebSocketServer({ server, path: '/ws/lan' });

// Heartbeat keep-alive (prevents Windows/macOS idle socket drops during long matches)
const heartbeatInterval = setInterval(() => {
  for (const client of wsClients.values()) {
    if (!client.isAlive) {
      try {
        client.ws.terminate();
      } catch {}
      continue;
    }
    client.isAlive = false;
    try {
      client.ws.ping();
    } catch {}
  }
}, 15000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

wss.on('connection', (ws) => {
  const clientId = `lan-${nextClientSeq++}`;
  const client = {
    id: clientId,
    ws,
    name: '指挥官',
    hostedRoomId: null,
    relayRoomId: null,
    peerId: null,
    isAlive: true,
  };
  wsClients.set(clientId, client);

  ws.on('pong', () => {
    client.isAlive = true;
  });

  sendWs(ws, {
    type: 'welcome',
    clientId,
    lanUrls: getLanUrls(),
    lanEndpoints: getLanEndpoints(),
    rooms: getRoomListPayload(),
  });

  ws.on('message', (raw) => {
    client.isAlive = true;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    switch (msg.type) {
      case 'ping':
        sendWs(ws, { type: 'pong', ts: msg.ts ?? Date.now() });
        break;

      case 'list_rooms':
        sendWs(ws, {
          type: 'rooms_update',
          rooms: getRoomListPayload(),
          lanUrls: getLanUrls(),
          lanEndpoints: getLanEndpoints(),
        });
        break;

      case 'publish_room': {
        const roomId = String(msg.roomId || '').trim();
        if (!roomId) return;
        if (client.hostedRoomId && client.hostedRoomId !== roomId) {
          lanRooms.delete(client.hostedRoomId);
        }
        client.hostedRoomId = roomId;
        client.name = String(msg.hostName || client.name).slice(0, 32);
        lanRooms.set(roomId, {
          roomId,
          hostClientId: clientId,
          hostName: client.name,
          mapTitle: String(msg.mapTitle || '标准战场'),
          modeLabel: String(msg.modeLabel || '常规作战'),
          memberCount: Number(msg.memberCount || 1),
          maxPlayers: Number(msg.maxPlayers || 8),
          modName: String(msg.modName || 'gonghui'),
          updatedAt: Date.now(),
        });
        broadcastRooms();
        break;
      }

      case 'unpublish_room': {
        if (client.hostedRoomId) {
          lanRooms.delete(client.hostedRoomId);
          client.hostedRoomId = null;
          broadcastRooms();
        }
        break;
      }

      // ---- Transparent WebSocket LAN Relay Transport (Windows <-> macOS zero-mDNS/UDP-block!) ----
      case 'ws_room_host': {
        const roomId = String(msg.roomId || '').trim();
        const peer = msg.peer && typeof msg.peer === 'object'
          ? { id: String(msg.peer.id || '').trim(), name: String(msg.peer.name || '房主').slice(0, 24) }
          : null;
        if (!roomId || !peer || !peer.id) return;

        if (client.relayRoomId && client.relayRoomId !== roomId) {
          leaveRelayRoom(client, 'left');
        }
        let members = relayRooms.get(roomId);
        if (!members) {
          members = new Map();
          relayRooms.set(roomId, members);
        }
        client.relayRoomId = roomId;
        client.peerId = peer.id;
        client.name = peer.name;
        members.set(peer.id, { clientId, peer });

        sendWs(ws, {
          type: 'ws_room_peers',
          roomId,
          peers: getRelayPeerList(roomId),
        });
        broadcastRooms();
        break;
      }

      case 'ws_room_join': {
        const roomId = String(msg.roomId || '').trim();
        const peer = msg.peer && typeof msg.peer === 'object'
          ? { id: String(msg.peer.id || '').trim(), name: String(msg.peer.name || '玩家').slice(0, 24) }
          : null;
        if (!roomId || !peer || !peer.id) {
          sendWs(ws, { type: 'ws_relay_error', message: '加入请求参数无效。' });
          return;
        }
        const members = relayRooms.get(roomId);
        if (!members || members.size === 0) {
          sendWs(ws, { type: 'ws_relay_error', message: `局域网房间 ${roomId} 不存在或房主尚未开启直连中继。` });
          return;
        }
        if (client.relayRoomId && client.relayRoomId !== roomId) {
          leaveRelayRoom(client, 'left');
        }

        client.relayRoomId = roomId;
        client.peerId = peer.id;
        client.name = peer.name;
        members.set(peer.id, { clientId, peer });

        const peerList = getRelayPeerList(roomId);
        sendWs(ws, {
          type: 'ws_room_peers',
          roomId,
          peers: peerList,
        });
        for (const [otherPeerId, entry] of members.entries()) {
          if (otherPeerId === peer.id) continue;
          const target = wsClients.get(entry.clientId);
          if (target) {
            sendWs(target.ws, {
              type: 'ws_peer_joined',
              roomId,
              peer,
              peers: peerList,
            });
          }
        }
        break;
      }

      case 'ws_peer_update': {
        const roomId = client.relayRoomId;
        const peerId = client.peerId;
        if (!roomId || !peerId) return;
        const members = relayRooms.get(roomId);
        const selfEntry = members?.get(peerId);
        if (!members || !selfEntry) return;
        const nextName = String(msg.name || selfEntry.peer.name).slice(0, 24);
        selfEntry.peer = { id: peerId, name: nextName };
        client.name = nextName;
        const peerList = getRelayPeerList(roomId);
        for (const [otherPeerId, entry] of members.entries()) {
          if (otherPeerId === peerId) continue;
          const target = wsClients.get(entry.clientId);
          if (target) {
            sendWs(target.ws, {
              type: 'ws_room_peers',
              roomId,
              peers: peerList,
            });
          }
        }
        break;
      }

      case 'ws_room_leave': {
        leaveRelayRoom(client, 'left');
        break;
      }

      case 'ws_relay_envelope': {
        const roomId = client.relayRoomId;
        const fromPeerId = client.peerId;
        if (!roomId || !fromPeerId || !msg.envelope) return;
        const members = relayRooms.get(roomId);
        if (!members) return;

        const targetPeerId = msg.targetPeerId ? String(msg.targetPeerId) : null;
        const excludedPeerId = msg.excludedPeerId ? String(msg.excludedPeerId) : null;

        if (targetPeerId) {
          const entry = members.get(targetPeerId);
          const target = entry ? wsClients.get(entry.clientId) : null;
          if (target) {
            sendWs(target.ws, {
              type: 'ws_relay_envelope',
              roomId,
              fromPeerId,
              envelope: msg.envelope,
            });
          }
          return;
        }

        for (const [peerId, entry] of members.entries()) {
          if (peerId === fromPeerId || peerId === excludedPeerId) continue;
          const target = wsClients.get(entry.clientId);
          if (target) {
            sendWs(target.ws, {
              type: 'ws_relay_envelope',
              roomId,
              fromPeerId,
              envelope: msg.envelope,
            });
          }
        }
        break;
      }

      // ---- Legacy WebRTC signaling relay (kept for backward compatibility) ----
      case 'request_join': {
        const room = lanRooms.get(String(msg.roomId || ''));
        if (!room) {
          sendWs(ws, { type: 'signal_error', message: '该局域网房间已关闭或不存在' });
          return;
        }
        const host = wsClients.get(room.hostClientId);
        if (!host) {
          lanRooms.delete(room.roomId);
          broadcastRooms();
          sendWs(ws, { type: 'signal_error', message: '房主已离线' });
          return;
        }
        client.name = String(msg.guestName || client.name).slice(0, 32);
        sendWs(host.ws, {
          type: 'incoming_join_request',
          roomId: room.roomId,
          guestClientId: clientId,
          guestName: client.name,
        });
        break;
      }

      case 'relay_offer': {
        const guest = wsClients.get(String(msg.guestClientId || ''));
        if (!guest) return;
        sendWs(guest.ws, {
          type: 'incoming_offer',
          roomId: String(msg.roomId || ''),
          hostClientId: clientId,
          payload: String(msg.payload || ''),
        });
        break;
      }

      case 'relay_answer': {
        const host = wsClients.get(String(msg.hostClientId || ''));
        if (!host) return;
        sendWs(host.ws, {
          type: 'incoming_answer',
          roomId: String(msg.roomId || ''),
          guestClientId: clientId,
          payload: String(msg.payload || ''),
        });
        break;
      }
    }
  });

  ws.on('close', () => {
    leaveRelayRoom(client, 'disconnect');
    if (client.hostedRoomId) {
      lanRooms.delete(client.hostedRoomId);
      broadcastRooms();
    }
    wsClients.delete(clientId);
  });
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`\n[提示] 端口 ${PORT} 已在运行游戏服务端，已为你直接打开客户端窗口：http://localhost:${PORT}\n`);
    process.exit(0);
  }
  console.error('[Server Error]', err);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const endpoints = getLanEndpoints();
  console.log('\n================================================================');
  console.log('  ★ 红色警戒2：共和国之辉 HD — 跨平台局域网服务端已启动 ★');
  console.log('================================================================');
  console.log(`  本机访问:                 http://localhost:${PORT}`);
  for (const ep of endpoints) {
    const tag = ep.recommended ? '[推荐物理网卡]' : ep.virtual ? '[虚拟/VPN网卡]' : '[备选网卡]';
    console.log(`  局域网地址 ${tag.padEnd(12)} ${ep.url}  (${ep.iface})`);
  }
  console.log('  联机传输协议:             内置高速 WebSocket 局域网中继 + WebRTC 兼容');
  console.log('  资源缓存目录 (.cache/):   自动缓存并加速局域网内全部电脑下载');
  console.log('================================================================\n');
});
