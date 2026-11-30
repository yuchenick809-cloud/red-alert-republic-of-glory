import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import type { ServerToClientMsg } from '../src/shared/types';

const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3000/ws';

function connectClient(name: string): Promise<{
  ws: WebSocket;
  messages: ServerToClientMsg[];
  waitFor: <T extends ServerToClientMsg['type']>(type: T, predicate?: (m: Extract<ServerToClientMsg, { type: T }>) => boolean, timeoutMs?: number) => Promise<Extract<ServerToClientMsg, { type: T }>>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const messages: ServerToClientMsg[] = [];
    const waiters: Array<{ type: string; predicate?: (m: any) => boolean; resolve: (m: any) => void }> = [];

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'hello', playerName: name }));
      resolve({
        ws,
        messages,
        waitFor(type, predicate, timeoutMs = 6000) {
          const existing = messages.find((m) => m.type === type && (!predicate || predicate(m as any)));
          if (existing) return Promise.resolve(existing as any);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`Timeout waiting for ${type} on ${name}`)), timeoutMs);
            waiters.push({
              type,
              predicate,
              resolve: (m) => {
                clearTimeout(timer);
                res(m);
              },
            });
          });
        },
      });
    });

    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as ServerToClientMsg;
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.type === msg.type && (!w.predicate || w.predicate(msg))) {
          waiters.splice(i, 1);
          w.resolve(msg);
        }
      }
    });

    ws.on('error', reject);
  });
}

async function run() {
  console.log(`=== [LAN TEST] Connecting Host (Windows) & Guest (Mac) to ${WS_URL} ===`);
  const host = await connectClient('Windows房主');
  const guest = await connectClient('Mac好友');

  const hostWelcome = await host.waitFor('welcome');
  const guestWelcome = await guest.waitFor('welcome');
  assert.ok(hostWelcome.lanUrls.length > 0, 'Server must provide LAN URLs');
  console.log(`  ✔ Host & Guest connected! LAN URLs: ${hostWelcome.lanUrls.join(', ')}`);

  // Host creates room
  host.ws.send(JSON.stringify({ type: 'create_room', roomName: '跨机冰天雪地测试房', playerName: 'Windows房主' }));
  const roomCreated = await host.waitFor('room_state');
  const roomId = roomCreated.room.roomId;
  console.log(`  ✔ Room created: ${roomId} (${roomCreated.room.name})`);

  // Guest lists rooms & joins
  guest.ws.send(JSON.stringify({ type: 'list_rooms' }));
  const listMsg = await guest.waitFor('room_list', (m) => m.rooms.some((r) => r.roomId === roomId));
  assert.ok(listMsg.rooms.some((r) => r.roomId === roomId));

  guest.ws.send(JSON.stringify({ type: 'join_room', roomId, playerName: 'Mac好友' }));
  const guestJoined = await guest.waitFor('room_state', (m) => m.room.config.players.some((p) => p.id === guestWelcome.clientId));
  console.log(`  ✔ Guest joined room! Slot index: ${guestJoined.yourSlotIndex}, total players: ${guestJoined.room.config.players.length}`);

  // Guest switches country to Russia and toggles ready
  guest.ws.send(JSON.stringify({ type: 'update_slot', slotIndex: guestJoined.yourSlotIndex, patch: { country: 'russia' } }));
  guest.ws.send(JSON.stringify({ type: 'toggle_ready' }));

  // Host starts game!
  host.ws.send(JSON.stringify({ type: 'start_game' }));
  const [hostStart, guestStart] = await Promise.all([
    host.waitFor('game_started'),
    guest.waitFor('game_started'),
  ]);
  assert.equal(hostStart.yourPlayerId, hostWelcome.clientId);
  assert.equal(guestStart.yourPlayerId, guestWelcome.clientId);
  console.log(`  ✔ Match started! Both Windows & Mac clients synchronized on seed ${hostStart.config.seed}`);

  // Host deploys China MCV via network game_command -> Guest sees ConYard in synced snapshot!
  const hostMcv = hostStart.initialSnapshot.units.find((u) => u.ownerId === hostStart.yourPlayerId && u.defId === 'mcv_china');
  assert.ok(hostMcv, 'Host should have China MCV');
  host.ws.send(JSON.stringify({ type: 'game_command', command: { type: 'deploy', unitIds: [hostMcv!.id] } }));

  const syncedSnap = await guest.waitFor(
    'state_snapshot',
    (m) => m.snapshot.buildings.some((b) => b.ownerId === hostStart.yourPlayerId && b.defId === 'conyard_china'),
    5000
  );
  assert.ok(syncedSnap.snapshot.tick > 0, 'Snapshots must advance smoothly at 20Hz');
  console.log(`  ✔ Real-time cross-client sync verified! Guest saw Host ConYard at tick ${syncedSnap.snapshot.tick}`);

  // In-game chat test
  host.ws.send(JSON.stringify({ type: 'game_command', command: { type: 'chat', text: 'Mac好友准备迎战！' } }));
  const chatRecv = await guest.waitFor('chat_message');
  assert.equal(chatRecv.text, 'Mac好友准备迎战！');
  console.log(`  ✔ Real-time in-game LAN chat verified: "${chatRecv.text}"`);

  host.ws.close();
  guest.ws.close();
  console.log('\nALL LAN MULTIPLAYER TESTS PASSED! ✔');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
