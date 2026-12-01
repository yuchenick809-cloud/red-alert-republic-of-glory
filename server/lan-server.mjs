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

function getLanUrls() {
  const ifaces = os.networkInterfaces();
  const urls = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${PORT}`);
      }
    }
  }
  if (urls.length === 0) urls.push(`http://localhost:${PORT}`);
  return urls;
}

function downloadFileWithRedirects(urlStr, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      urlStr,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (RedAlert2-RepublicOfGlory-LAN/2.0)',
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

function streamFileWithHeaders(req, res, filePath, contentType) {
  const stat = fs.statSync(filePath);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Accept-Ranges', 'bytes');

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? parseInt(match[2], 10) : stat.size - 1;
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

// ============================================================
// ZERO-CONFIG LAN ROOM DISCOVERY & WEBRTC AUTO-SIGNALING STATE
// ============================================================
const wsClients = new Map(); // clientId -> { id, ws, name, hostedRoomId }
const lanRooms = new Map();  // roomId -> { roomId, hostClientId, hostName, mapTitle, modeLabel, memberCount, maxPlayers, modName, updatedAt }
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
  }));
}

function broadcastRooms() {
  const rooms = getRoomListPayload();
  const lanUrls = getLanUrls();
  for (const c of wsClients.values()) {
    sendWs(c.ws, { type: 'rooms_update', rooms, lanUrls });
  }
}

// ============================================================
// HTTP SERVER (STATIC DIST + LOCAL ASSET CACHE + LAN INFO)
// ============================================================
const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // COOP/COEP headers enable SharedArrayBuffer / WASM smoothly across Chrome/Edge/Safari
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');

  if (pathname === '/api/lan-info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        hostname: os.hostname(),
        port: PORT,
        lanUrls: getLanUrls(),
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
      res.writeHead(404);
      res.end('Unknown cache key');
      return;
    }
    try {
      const filePath = await ensureCachedFile(key);
      const ext = path.extname(filePath).toLowerCase();
      streamFileWithHeaders(req, res, filePath, MIME_TYPES[ext] || 'application/octet-stream');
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
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>请先运行 npm run build 构建前端，再运行 npm start 启动服务。</h2>');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  streamFileWithHeaders(req, res, filePath, MIME_TYPES[ext] || 'application/octet-stream');
});

// ============================================================
// WEBSOCKET LAN SIGNALING SERVER (/ws/lan)
// ============================================================
const wss = new WebSocketServer({ server, path: '/ws/lan' });

wss.on('connection', (ws) => {
  const clientId = `lan-${nextClientSeq++}`;
  const client = { id: clientId, ws, name: '指挥官', hostedRoomId: null };
  wsClients.set(clientId, client);

  sendWs(ws, {
    type: 'welcome',
    clientId,
    lanUrls: getLanUrls(),
    rooms: getRoomListPayload(),
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    switch (msg.type) {
      case 'list_rooms':
        sendWs(ws, { type: 'rooms_update', rooms: getRoomListPayload(), lanUrls: getLanUrls() });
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
  const urls = getLanUrls();
  console.log('\n================================================================');
  console.log('  ★ 红色警戒2：共和国之辉 HD — 跨平台局域网服务端已启动 ★');
  console.log('================================================================');
  console.log(`  本机访问:                 http://localhost:${PORT}`);
  for (const u of urls) {
    console.log(`  局域网跨机地址 (Win/Mac):  ${u}`);
  }
  console.log('  资源缓存目录 (.cache/):   自动缓存并加速局域网内全部电脑下载');
  console.log('================================================================\n');
});
