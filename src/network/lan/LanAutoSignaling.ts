// ============================================================
// Zero-Config Local LAN Auto-Discovery, NIC Info & Signaling Client
// ============================================================

export interface LanEndpointInfo {
  ip: string;
  iface: string;
  url: string;
  virtual: boolean;
  recommended: boolean;
}

export interface DiscoveredLanRoom {
  roomId: string;
  hostName: string;
  mapTitle: string;
  modeLabel: string;
  memberCount: number;
  maxPlayers: number;
  modName: string;
  relayReady?: boolean;
}

export interface LanAutoSignalingCallbacks {
  onStatusChange?: (connected: boolean, lanUrls: string[], lanEndpoints: LanEndpointInfo[]) => void;
  onRoomsUpdate?: (rooms: DiscoveredLanRoom[]) => void;
  onJoinRequest?: (req: { roomId: string; guestClientId: string; guestName: string }) => Promise<string | undefined>;
  onIncomingOffer?: (offer: { roomId: string; hostClientId: string; payload: string }) => Promise<string | undefined>;
  onIncomingAnswer?: (answer: { roomId: string; guestClientId: string; payload: string }) => Promise<void>;
  onError?: (msg: string) => void;
}

export class LanAutoSignalingClient {
  private ws: WebSocket | null = null;
  private cb: LanAutoSignalingCallbacks;
  public connected = false;
  public clientId: string | null = null;
  public lanUrls: string[] = [];
  public lanEndpoints: LanEndpointInfo[] = [];
  public rooms: DiscoveredLanRoom[] = [];
  private disposed = false;
  private reconnectTimer: number | null = null;

  constructor(cb: LanAutoSignalingCallbacks) {
    this.cb = cb;
  }

  public connect(): void {
    if (this.disposed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/lan`;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.send({ type: 'list_rooms' });
        this.cb.onStatusChange?.(true, this.lanUrls, this.lanEndpoints);
      };

      ws.onmessage = async (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.type === 'welcome') {
          this.clientId = msg.clientId;
          this.lanUrls = msg.lanUrls || [];
          this.lanEndpoints = msg.lanEndpoints || [];
          this.rooms = msg.rooms || [];
          this.cb.onStatusChange?.(true, this.lanUrls, this.lanEndpoints);
          this.cb.onRoomsUpdate?.(this.rooms);
        } else if (msg.type === 'rooms_update') {
          this.lanUrls = msg.lanUrls || this.lanUrls;
          this.lanEndpoints = msg.lanEndpoints || this.lanEndpoints;
          this.rooms = msg.rooms || [];
          this.cb.onStatusChange?.(true, this.lanUrls, this.lanEndpoints);
          this.cb.onRoomsUpdate?.(this.rooms);
        } else if (msg.type === 'incoming_join_request') {
          try {
            const offerPayload = await this.cb.onJoinRequest?.(msg);
            if (offerPayload) {
              this.send({
                type: 'relay_offer',
                roomId: msg.roomId,
                guestClientId: msg.guestClientId,
                payload: offerPayload,
              });
            }
          } catch (e: any) {
            this.cb.onError?.(e?.message || '生成局域网邀请失败');
          }
        } else if (msg.type === 'incoming_offer') {
          try {
            const answerPayload = await this.cb.onIncomingOffer?.(msg);
            if (answerPayload) {
              this.send({
                type: 'relay_answer',
                roomId: msg.roomId,
                hostClientId: msg.hostClientId,
                payload: answerPayload,
              });
            }
          } catch (e: any) {
            this.cb.onError?.(e?.message || '自动加入局域网房间失败');
          }
        } else if (msg.type === 'incoming_answer') {
          try {
            await this.cb.onIncomingAnswer?.(msg);
          } catch (e: any) {
            this.cb.onError?.(e?.message || '完成局域网连接握手失败');
          }
        } else if (msg.type === 'signal_error') {
          this.cb.onError?.(msg.message);
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.cb.onStatusChange?.(false, this.lanUrls, this.lanEndpoints);
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 3000);
        }
      };

      ws.onerror = () => {
        // Fallback silently when running purely static without lan-server
      };
    } catch {
      // Ignore
    }
  }

  public publishRoom(info: DiscoveredLanRoom): void {
    this.send({ type: 'publish_room', ...info });
  }

  public unpublishRoom(): void {
    this.send({ type: 'unpublish_room' });
  }

  public requestJoin(roomId: string, guestName: string): void {
    this.send({ type: 'request_join', roomId, guestName });
  }

  public refreshRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.unpublishRoom();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private send(obj: any): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }
}
