import type {
  ClientToServerMsg,
  GameConfig,
  LobbyPlayerSlot,
  PlayerCommand,
  RoomState,
  RoomSummary,
  ServerToClientMsg,
  StateSnapshot,
} from '../shared/types';

export interface NetworkCallbacks {
  onConnected?: (clientId: string, lanUrls: string[], discovered: Array<{ name: string; url: string; rooms: number }>) => void;
  onDisconnected?: () => void;
  onRoomList?: (rooms: RoomSummary[], discovered: Array<{ name: string; url: string; rooms: number }>) => void;
  onRoomState?: (room: RoomState, yourSlotIndex: number) => void;
  onGameStarted?: (config: GameConfig, yourPlayerId: string, initialSnapshot: StateSnapshot) => void;
  onSnapshot?: (snapshot: StateSnapshot) => void;
  onChat?: (sender: string, color: string, text: string, teamOnly?: boolean) => void;
  onError?: (message: string) => void;
  onPing?: (ms: number) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private cb: NetworkCallbacks;
  public clientId: string | null = null;
  public connected = false;
  public lanUrls: string[] = [];
  public pingMs = 0;
  private pingInterval: number | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.cb = callbacks;
  }

  public connect(customUrl?: string, playerName = '指挥官'): void {
    this.disconnect();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = customUrl || `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.send({ type: 'hello', playerName });
        this.send({ type: 'list_rooms' });
        this.pingInterval = window.setInterval(() => {
          if (this.connected) this.send({ type: 'ping', ts: Date.now() });
        }, 2500);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerToClientMsg;
          this.handleMessage(msg);
        } catch {
          // Ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.connected = false;
        if (this.pingInterval !== null) {
          window.clearInterval(this.pingInterval);
          this.pingInterval = null;
        }
        this.cb.onDisconnected?.();
      };

      ws.onerror = () => {
        this.cb.onError?.('无法连接局域网服务端（请确认房主已运行服务端）');
      };
    } catch {
      this.cb.onError?.('WebSocket 连接地址无效');
    }
  }

  public disconnect(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }

  public send(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public sendCommand(command: PlayerCommand): void {
    this.send({ type: 'game_command', command });
  }

  public createRoom(roomName: string, playerName: string): void {
    this.send({ type: 'create_room', roomName, playerName });
  }

  public joinRoom(roomId: string, playerName: string): void {
    this.send({ type: 'join_room', roomId, playerName });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  public updateSlot(slotIndex: number, patch: Partial<LobbyPlayerSlot>): void {
    this.send({ type: 'update_slot', slotIndex, patch });
  }

  public updateConfig(patch: Partial<GameConfig>): void {
    this.send({ type: 'update_config', patch });
  }

  public addAI(): void {
    this.send({ type: 'add_ai' });
  }

  public removeSlot(slotIndex: number): void {
    this.send({ type: 'remove_slot', slotIndex });
  }

  public toggleReady(): void {
    this.send({ type: 'toggle_ready' });
  }

  public sendLobbyChat(text: string): void {
    this.send({ type: 'lobby_chat', text });
  }

  public startGame(): void {
    this.send({ type: 'start_game' });
  }

  private handleMessage(msg: ServerToClientMsg): void {
    switch (msg.type) {
      case 'welcome':
        this.clientId = msg.clientId;
        this.lanUrls = msg.lanUrls;
        this.cb.onConnected?.(msg.clientId, msg.lanUrls, msg.discoveredServers);
        break;
      case 'room_list':
        this.cb.onRoomList?.(msg.rooms, msg.discoveredServers);
        break;
      case 'room_state':
        this.cb.onRoomState?.(msg.room, msg.yourSlotIndex);
        break;
      case 'game_started':
        this.cb.onGameStarted?.(msg.config, msg.yourPlayerId, msg.initialSnapshot);
        break;
      case 'state_snapshot':
        this.cb.onSnapshot?.(msg.snapshot);
        break;
      case 'chat_message':
        this.cb.onChat?.(msg.sender, msg.color, msg.text, msg.teamOnly);
        break;
      case 'error':
        this.cb.onError?.(msg.message);
        break;
      case 'pong':
        this.pingMs = Math.max(1, Date.now() - msg.ts);
        this.cb.onPing?.(this.pingMs);
        break;
    }
  }
}
