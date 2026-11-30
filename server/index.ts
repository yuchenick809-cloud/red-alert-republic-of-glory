import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { GameEngine } from '../src/engine/GameEngine';
import { FACTION_COLORS, SIM_TPS } from '../src/shared/constants';
import { MAPS } from '../src/shared/maps';
import type {
  ClientToServerMsg,
  CountryId,
  GameConfig,
  RoomState,
  RoomSummary,
  ServerToClientMsg,
} from '../src/shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3000);
const UDP_PORT = 3001;

interface ConnectedClient {
  id: string;
  name: string;
  ws: WebSocket;
  roomId: string | null;
}

interface ActiveRoom {
  state: RoomState;
  engine: GameEngine | null;
  tickTimer: NodeJS.Timeout | null;
  clients: Set<string>;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, ActiveRoom>();
const discoveredServers = new Map<string, { name: string; url: string; rooms: number; lastSeen: number }>();

let nextClientNum = 1;
let nextRoomNum = 1;

function getLanUrls(): string[] {
  const ifaces = os.networkInterfaces();
  const urls: string[] = [];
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

function sendMsg(ws: WebSocket, msg: ServerToClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function getRoomSummaries(): RoomSummary[] {
  return Array.from(rooms.values()).map((r) => {
    const map = MAPS[r.state.config.mapId] ?? MAPS.arctic_circle;
    const hostSlot = r.state.config.players.find((p) => p.isHost);
    return {
      roomId: r.state.roomId,
      name: r.state.name,
      hostName: hostSlot?.name ?? '房主',
      mapId: r.state.config.mapId,
      mode: r.state.config.mode,
      playerCount: r.state.config.players.length,
      maxPlayers: map.maxPlayers,
      status: r.state.status,
    };
  });
}

function getDiscoveredList(): Array<{ name: string; url: string; rooms: number }> {
  const now = Date.now();
  const ownUrls = new Set(getLanUrls());
  const out: Array<{ name: string; url: string; rooms: number }> = [];
  for (const [k, v] of discoveredServers.entries()) {
    if (now - v.lastSeen > 12000) {
      discoveredServers.delete(k);
      continue;
    }
    if (!ownUrls.has(v.url)) {
      out.push({ name: v.name, url: v.url, rooms: v.rooms });
    }
  }
  return out;
}

function broadcastRoomList(): void {
  const summaries = getRoomSummaries();
  const discovered = getDiscoveredList();
  for (const c of clients.values()) {
    if (!c.roomId) {
      sendMsg(c.ws, { type: 'room_list', rooms: summaries, discoveredServers: discovered });
    }
  }
}

function broadcastRoomState(room: ActiveRoom): void {
  room.state.lanUrls = getLanUrls();
  for (const cid of room.clients) {
    const c = clients.get(cid);
    if (!c) continue;
    const slotIdx = room.state.config.players.findIndex((p) => p.id === cid);
    sendMsg(c.ws, { type: 'room_state', room: room.state, yourSlotIndex: slotIdx });
  }
}

function createDefaultRoomConfig(hostClient: ConnectedClient): GameConfig {
  return {
    mode: 'battle',
    mapId: 'arctic_circle',
    startingCredits: 15000,
    unitCount: 4,
    gameSpeed: 3,
    shortGame: true,
    superweapons: true,
    mcvRepacks: true,
    crates: true,
    fogOfWar: true,
    buildOffAlly: true,
    seed: Math.floor(Math.random() * 1000000),
    players: [
      {
        slotIndex: 0,
        id: hostClient.id,
        name: hostClient.name,
        isAI: false,
        aiDifficulty: 'medium',
        country: 'china',
        colorIndex: 0,
        team: 1,
        spawnIndex: -1,
        ready: true,
        isHost: true,
        connected: true,
      },
      {
        slotIndex: 1,
        id: `ai-init-${Date.now()}`,
        name: '电脑 AI (可被好友替换)',
        isAI: true,
        aiDifficulty: 'medium',
        country: 'usa',
        colorIndex: 1,
        team: 2,
        spawnIndex: -1,
        ready: true,
      },
    ],
  };
}

function leaveCurrentRoom(client: ConnectedClient): void {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) return;

  room.clients.delete(client.id);

  if (room.state.status === 'lobby') {
    room.state.config.players = room.state.config.players.filter((p) => p.id !== client.id);
    room.state.config.players.forEach((p, i) => (p.slotIndex = i));

    if (room.clients.size === 0) {
      cleanupRoom(room);
    } else {
      if (room.state.hostId === client.id) {
        const nextHuman = room.state.config.players.find((p) => !p.isAI);
        if (nextHuman) {
          room.state.hostId = nextHuman.id;
          nextHuman.isHost = true;
          nextHuman.ready = true;
        }
      }
      broadcastRoomState(room);
    }
  } else if (room.clients.size === 0) {
    cleanupRoom(room);
  }

  broadcastRoomList();
}

function cleanupRoom(room: ActiveRoom): void {
  if (room.tickTimer) {
    clearInterval(room.tickTimer);
    room.tickTimer = null;
  }
  room.engine = null;
  rooms.delete(room.state.roomId);
}

function startRoomMatch(room: ActiveRoom): void {
  room.state.status = 'playing';
  room.state.config.seed = Math.floor(Math.random() * 1000000);
  const engine = new GameEngine(room.state.config);
  room.engine = engine;

  // Send initial full snapshot to every human client in the room
  for (const cid of room.clients) {
    const c = clients.get(cid);
    if (!c) continue;
    const initSnap = engine.createSnapshot(cid, true);
    sendMsg(c.ws, {
      type: 'game_started',
      config: room.state.config,
      yourPlayerId: cid,
      initialSnapshot: initSnap,
    });
  }
  engine.clearDirtyTiles();

  // Authoritative 20Hz simulation loop!
  room.tickTimer = setInterval(() => {
    if (!room.engine) return;
    room.engine.step();

    for (const cid of room.clients) {
      const c = clients.get(cid);
      if (!c) continue;
      const snap = room.engine.createSnapshot(cid, false);
      sendMsg(c.ws, { type: 'state_snapshot', snapshot: snap });
    }
    room.engine.clearDirtyTiles();

    if (room.engine.winnerTeamOrPlayer) {
      room.state.status = 'finished';
      if (room.tickTimer) {
        clearInterval(room.tickTimer);
        room.tickTimer = null;
      }
      broadcastRoomList();
    }
  }, Math.round(1000 / SIM_TPS));

  broadcastRoomList();
}

function handleClientMessage(client: ConnectedClient, msg: ClientToServerMsg): void {
  switch (msg.type) {
    case 'hello': {
      client.name = msg.playerName.slice(0, 24) || client.name;
      sendMsg(client.ws, {
        type: 'welcome',
        clientId: client.id,
        lanUrls: getLanUrls(),
        discoveredServers: getDiscoveredList(),
      });
      break;
    }

    case 'ping': {
      sendMsg(client.ws, { type: 'pong', ts: msg.ts });
      break;
    }

    case 'list_rooms': {
      sendMsg(client.ws, {
        type: 'room_list',
        rooms: getRoomSummaries(),
        discoveredServers: getDiscoveredList(),
      });
      break;
    }

    case 'create_room': {
      leaveCurrentRoom(client);
      client.name = msg.playerName.slice(0, 24) || client.name;
      const roomId = `room-${nextRoomNum++}`;
      const room: ActiveRoom = {
        state: {
          roomId,
          name: msg.roomName.slice(0, 32) || '红警联机房',
          hostId: client.id,
          status: 'lobby',
          config: createDefaultRoomConfig(client),
          chat: [
            {
              sender: '系统',
              color: '#69f0ae',
              text: `${client.name} 创建了局域网对战房间！同局域网 Windows / Mac 好友打开链接即可加入。`,
              time: Date.now(),
            },
          ],
          lanUrls: getLanUrls(),
        },
        engine: null,
        tickTimer: null,
        clients: new Set([client.id]),
      };
      rooms.set(roomId, room);
      client.roomId = roomId;
      broadcastRoomState(room);
      broadcastRoomList();
      break;
    }

    case 'join_room': {
      const room = rooms.get(msg.roomId);
      if (!room) {
        sendMsg(client.ws, { type: 'error', message: '目标房间不存在或已关闭' });
        return;
      }
      if (room.state.status !== 'lobby') {
        sendMsg(client.ws, { type: 'error', message: '该房间已开始游戏' });
        return;
      }
      leaveCurrentRoom(client);
      client.name = msg.playerName.slice(0, 24) || client.name;

      const map = MAPS[room.state.config.mapId] ?? MAPS.arctic_circle;
      // Replace the last AI slot if room is full, otherwise append!
      const aiIdx = room.state.config.players.findIndex((p) => p.isAI);
      const usedColors = new Set(room.state.config.players.map((p) => p.colorIndex));
      let freeColor = 0;
      for (let i = 0; i < FACTION_COLORS.length; i++) {
        if (!usedColors.has(i)) {
          freeColor = i;
          break;
        }
      }

      const newSlot = {
        slotIndex: room.state.config.players.length,
        id: client.id,
        name: client.name,
        isAI: false,
        aiDifficulty: 'medium' as const,
        country: 'china' as CountryId,
        colorIndex: freeColor,
        team: room.state.config.mode === 'ffa' ? 0 : 2,
        spawnIndex: -1,
        ready: false,
        isHost: false,
        connected: true,
      };

      if (room.state.config.players.length < map.maxPlayers) {
        room.state.config.players.push(newSlot);
      } else if (aiIdx >= 0) {
        newSlot.slotIndex = aiIdx;
        room.state.config.players[aiIdx] = newSlot;
      } else {
        sendMsg(client.ws, { type: 'error', message: '房间已满员' });
        return;
      }

      room.clients.add(client.id);
      client.roomId = room.state.roomId;
      room.state.chat.push({
        sender: '系统',
        color: '#80d8ff',
        text: `${client.name} 加入了房间！`,
        time: Date.now(),
      });
      broadcastRoomState(room);
      broadcastRoomList();
      break;
    }

    case 'leave_room': {
      leaveCurrentRoom(client);
      break;
    }

    case 'update_slot': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby') return;
      const slot = room.state.config.players[msg.slotIndex];
      if (!slot) return;
      const isHost = room.state.hostId === client.id;
      if (!isHost && slot.id !== client.id) return;

      if (msg.patch.country) slot.country = msg.patch.country;
      if (msg.patch.colorIndex !== undefined) slot.colorIndex = msg.patch.colorIndex;
      if (msg.patch.team !== undefined) slot.team = msg.patch.team;
      if (msg.patch.aiDifficulty && isHost && slot.isAI) slot.aiDifficulty = msg.patch.aiDifficulty;
      broadcastRoomState(room);
      break;
    }

    case 'add_ai': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby' || room.state.hostId !== client.id) return;
      const map = MAPS[room.state.config.mapId] ?? MAPS.arctic_circle;
      if (room.state.config.players.length >= map.maxPlayers) return;
      const idx = room.state.config.players.length;
      const countries: CountryId[] = ['usa', 'russia', 'china', 'france', 'iraq', 'korea', 'germany', 'libya'];
      room.state.config.players.push({
        slotIndex: idx,
        id: `ai-${Date.now()}-${idx}`,
        name: `电脑 AI ${idx}`,
        isAI: true,
        aiDifficulty: 'medium',
        country: countries[idx % countries.length],
        colorIndex: idx % FACTION_COLORS.length,
        team: room.state.config.mode === 'ffa' ? 0 : (idx % 2) + 1,
        spawnIndex: -1,
        ready: true,
      });
      broadcastRoomState(room);
      broadcastRoomList();
      break;
    }

    case 'remove_slot': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby' || room.state.hostId !== client.id) return;
      const slot = room.state.config.players[msg.slotIndex];
      if (!slot || slot.isHost) return;
      room.state.config.players.splice(msg.slotIndex, 1);
      room.state.config.players.forEach((p, i) => (p.slotIndex = i));
      if (!slot.isAI) {
        const kicked = clients.get(slot.id);
        if (kicked) {
          room.clients.delete(kicked.id);
          kicked.roomId = null;
          sendMsg(kicked.ws, { type: 'error', message: '你已被房主移出房间' });
        }
      }
      broadcastRoomState(room);
      broadcastRoomList();
      break;
    }

    case 'update_config': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby' || room.state.hostId !== client.id) return;
      Object.assign(room.state.config, msg.patch);
      const map = MAPS[room.state.config.mapId] ?? MAPS.arctic_circle;
      if (room.state.config.players.length > map.maxPlayers) {
        room.state.config.players.length = map.maxPlayers;
      }
      broadcastRoomState(room);
      broadcastRoomList();
      break;
    }

    case 'toggle_ready': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby') return;
      const slot = room.state.config.players.find((p) => p.id === client.id);
      if (slot) {
        slot.ready = !slot.ready;
        broadcastRoomState(room);
      }
      break;
    }

    case 'lobby_chat': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room) return;
      const slot = room.state.config.players.find((p) => p.id === client.id);
      const color = slot ? FACTION_COLORS[slot.colorIndex % FACTION_COLORS.length].hex : '#ffd54f';
      room.state.chat.push({ sender: client.name, color, text: msg.text.slice(0, 200), time: Date.now() });
      if (room.state.chat.length > 50) room.state.chat.shift();
      broadcastRoomState(room);
      break;
    }

    case 'start_game': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || room.state.status !== 'lobby' || room.state.hostId !== client.id) return;
      if (room.state.config.players.length < 2) {
        sendMsg(client.ws, { type: 'error', message: '至少需要 2 名参战方（可添加 AI 或等待好友加入）' });
        return;
      }
      startRoomMatch(room);
      break;
    }

    case 'game_command': {
      const room = client.roomId ? rooms.get(client.roomId) : null;
      if (!room || !room.engine) return;
      if (msg.command.type === 'chat') {
        const p = room.engine.players[client.id];
        const color = p?.color ?? '#ffd54f';
        for (const cid of room.clients) {
          const c = clients.get(cid);
          if (c) sendMsg(c.ws, { type: 'chat_message', sender: client.name, color, text: msg.command.text.slice(0, 200) });
        }
        return;
      }
      room.engine.executeCommand(client.id, msg.command);
      break;
    }
  }
}

// ============================================================
// HTTP Static Server + API + WebSocket Upgrade
// ============================================================
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ name: 'Red Alert 2: Republic of Glory HD', lanUrls: getLanUrls(), rooms: getRoomSummaries() }));
    return;
  }

  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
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
    res.end('<h2>请先运行 npm run build 构建前端，或使用 npm run start:prod 启动。</h2>');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const id = `player-${nextClientNum++}`;
  const client: ConnectedClient = { id, name: `指挥官_${nextClientNum}`, ws, roomId: null };
  clients.set(id, client);

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(String(data)) as ClientToServerMsg;
      handleClientMessage(client, msg);
    } catch {
      // Ignore invalid JSON
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(client);
    clients.delete(id);
  });
});

// ============================================================
// UDP LAN Auto-Discovery (Port 3001)
// ============================================================
function startLanDiscovery(): void {
  try {
    const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('error', () => {
      // Safe fallback if UDP broadcast port is restricted on OS firewall
    });
    udp.on('message', (msg) => {
      try {
        const data = JSON.parse(msg.toString('utf8'));
        if (data.app === 'ra2-rog' && typeof data.url === 'string') {
          discoveredServers.set(data.url, {
            name: String(data.name || '红警局域网主机'),
            url: data.url,
            rooms: Number(data.rooms || 0),
            lastSeen: Date.now(),
          });
        }
      } catch {
        // Ignore unrelated UDP packets
      }
    });
    udp.bind(UDP_PORT, () => {
      try {
        udp.setBroadcast(true);
      } catch {
        // Ignore
      }
    });

    setInterval(() => {
      const urls = getLanUrls();
      const payload = Buffer.from(
        JSON.stringify({
          app: 'ra2-rog',
          name: `${os.hostname()} 红警主机`,
          url: urls[0],
          rooms: rooms.size,
        })
      );
      try {
        udp.send(payload, 0, payload.length, UDP_PORT, '255.255.255.255');
      } catch {
        // Ignore broadcast error
      }
    }, 3500);
  } catch {
    // Ignore UDP init failure
  }
}

server.listen(PORT, '0.0.0.0', () => {
  const urls = getLanUrls();
  console.log('\n============================================================');
  console.log('  ★ 红色警戒2：共和国之辉 HD — 局域网联机服务端已启动 ★');
  console.log('============================================================');
  console.log(`  本机打开:  http://localhost:${PORT}`);
  for (const u of urls) {
    console.log(`  局域网跨机地址 (Windows/Mac 浏览器直连):  ${u}`);
  }
  console.log('============================================================\n');
  startLanDiscovery();
});
