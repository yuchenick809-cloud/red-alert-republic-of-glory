import { EventDispatcher } from '@/util/event';
import {
    decodeLanQrPacket,
    encodeLanQrPacket,
    LanInvitePacket,
    LanJoinResponsePacket,
    LanPeerIdentity,
} from '@/network/lan/LanQrPayload';
import { formatSdpCandidateSummary, getSdpCandidateWarning, summarizeSdpCandidates } from '@/network/lan/SdpCandidateDiagnostics';

type ControlEnvelope =
    | {
        type: 'hello';
        roomId: string;
        self: LanPeerIdentity;
        members: LanPeerIdentity[];
    }
    | {
        type: 'room-sync';
        roomId: string;
        members: LanPeerIdentity[];
    }
    | {
        type: 'member-join';
        roomId: string;
        member: LanPeerIdentity;
    }
    | {
        type: 'member-leave';
        roomId: string;
        peerId: string;
        reason: 'left' | 'disconnect';
    }
    | {
        type: 'mesh-connect-request';
        roomId: string;
        target: LanPeerIdentity;
    }
    | {
        type: 'relay-signal';
        roomId: string;
        source: LanPeerIdentity;
        targetPeerId: string;
        signalType: 'offer' | 'answer';
        description: RTCSessionDescriptionInit;
    }
    | {
        type: 'chat';
        roomId: string;
        from: LanPeerIdentity;
        text: string;
        timestamp: number;
    }
    | {
        type: 'app-message';
        roomId: string;
        from: LanPeerIdentity;
        payload: unknown;
    };

type LinkRole = 'inviter' | 'joiner' | 'mesh-offerer' | 'mesh-answerer' | 'ws-relay';
type LinkStatus = 'connecting' | 'connected' | 'closed';
type LinkTransport = 'webrtc' | 'ws-relay';

interface LinkContext {
    key: string;
    transport: LinkTransport;
    peer?: LanPeerIdentity;
    pc?: RTCPeerConnection;
    channel?: RTCDataChannel;
    role: LinkRole;
    status: LinkStatus;
}

interface PendingInvite {
    inviteId: string;
    context: LinkContext;
}

interface ActiveQrPayload {
    kind: 'invite' | 'join-response';
    text: string;
    title: string;
    description: string;
}

export interface LanMemberSnapshot extends LanPeerIdentity {
    isSelf: boolean;
    isDirect: boolean;
    status: 'self' | 'known' | 'connected' | 'connecting';
}

export interface LanMeshSnapshot {
    self: LanPeerIdentity;
    roomId?: string;
    isInRoom: boolean;
    roomReady: boolean;
    directPeerCount: number;
    transportMode: 'ws-relay' | 'webrtc' | 'idle';
    members: LanMemberSnapshot[];
    activeQrPayloadText: string;
    activeQrPayloadKind?: 'invite' | 'join-response';
    activeQrPayloadTitle?: string;
    activeQrPayloadDescription?: string;
}

export interface LanMeshLogEntry {
    level: 'info' | 'warn' | 'error';
    text: string;
    timestamp: number;
}

export interface LanMeshChatEntry {
    from: LanPeerIdentity;
    text: string;
    timestamp: number;
}

export interface LanMeshAppMessage {
    from: LanPeerIdentity;
    payload: unknown;
    timestamp: number;
}

const ICE_GATHER_TIMEOUT_MILLIS = 10000;

function generateId(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const random = (Math.random() * 16) | 0;
        const value = char === 'x' ? random : (random & 0x3) | 0x8;
        return value.toString(16);
    });
}

function generateShortCode(): string {
    return generateId().replace(/-/g, '').slice(0, 6).toUpperCase();
}

function createPeerConnection(): RTCPeerConnection {
    if (typeof RTCPeerConnection === 'undefined') {
        throw new Error('当前浏览器不支持 WebRTC。');
    }
    return new RTCPeerConnection({
        iceServers: [],
    });
}

export class LanMeshSession {
    private readonly self: LanPeerIdentity = {
        id: generateId(),
        name: `玩家-${generateShortCode()}`,
    };
    private roomId?: string;
    private readonly members = new Map<string, LanPeerIdentity>();
    private readonly linksByKey = new Map<string, LinkContext>();
    private readonly directLinks = new Map<string, LinkContext>();
    private pendingInvite?: PendingInvite;
    private activeQrPayload?: ActiveQrPayload;
    private relayWs?: WebSocket;
    private relayRoomId?: string;
    private relayKeepaliveTimer?: number;
    private pendingRelayJoin?: {
        resolve: () => void;
        reject: (err: Error) => void;
        timer: number;
    };

    public readonly onSnapshotChange = new EventDispatcher<this, LanMeshSnapshot>();
    public readonly onLog = new EventDispatcher<this, LanMeshLogEntry>();
    public readonly onChat = new EventDispatcher<this, LanMeshChatEntry>();
    public readonly onAppMessage = new EventDispatcher<this, LanMeshAppMessage>();

    constructor() {
        this.members.set(this.self.id, this.self);
    }

    getSnapshot(): LanMeshSnapshot {
        return this.createSnapshot();
    }

    getSelf(): LanPeerIdentity {
        return { ...this.self };
    }

    ensureLocalRoom(): LanMeshSnapshot {
        this.ensureRoom();
        this.dispatchSnapshot();
        return this.createSnapshot();
    }

    updateSelfName(name: string): void {
        const trimmed = name.trim();
        if (!trimmed || trimmed === this.self.name) {
            return;
        }
        this.self.name = trimmed.slice(0, 24);
        this.members.set(this.self.id, { ...this.self });
        if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN && this.relayRoomId) {
            this.relayWs.send(JSON.stringify({
                type: 'ws_peer_update',
                name: this.self.name,
            }));
        }
        if (this.isInRoom()) {
            this.broadcastRoomSync();
        }
        this.dispatchSnapshot();
    }

    async attachWsRelayHost(roomId?: string): Promise<void> {
        if (roomId && !this.roomId) {
            this.roomId = roomId;
            this.members.set(this.self.id, { ...this.self });
        }
        this.ensureRoom();
        const activeRoomId = this.roomId!;
        if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN && this.relayRoomId === activeRoomId) {
            return;
        }
        const ws = await this.openRelaySocket();
        this.relayRoomId = activeRoomId;
        ws.send(JSON.stringify({
            type: 'ws_room_host',
            roomId: activeRoomId,
            peer: { ...this.self },
        }));
        this.log('info', `房间 ${activeRoomId} 已启用局域网高速 WebSocket 中继直连。`);
        this.dispatchSnapshot();
    }

    async joinWsRelayRoom(roomId: string): Promise<void> {
        const normalizedRoomId = roomId.trim();
        if (!normalizedRoomId) {
            throw new Error('无效的局域网房间号。');
        }
        this.reset();
        this.roomId = normalizedRoomId;
        this.members.set(this.self.id, { ...this.self });
        this.dispatchSnapshot();

        const ws = await this.openRelaySocket();
        this.relayRoomId = normalizedRoomId;

        await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(() => {
                this.pendingRelayJoin = undefined;
                reject(new Error('连接局域网房间超时，请刷新房间列表后重试。'));
            }, 6000);
            this.pendingRelayJoin = { resolve, reject, timer };
            ws.send(JSON.stringify({
                type: 'ws_room_join',
                roomId: normalizedRoomId,
                peer: { ...this.self },
            }));
        });
        this.log('info', `已通过局域网高速中继加入房间 ${normalizedRoomId}。`);
        this.dispatchSnapshot();
    }

    private openRelaySocket(): Promise<WebSocket> {
        if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN) {
            return Promise.resolve(this.relayWs);
        }
        this.closeRelaySocket(false);
        return new Promise<WebSocket>((resolve, reject) => {
            const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const url = `${proto}//${window.location.host}/ws/lan`;
            let settled = false;
            const ws = new WebSocket(url);
            this.relayWs = ws;

            const openTimer = window.setTimeout(() => {
                if (!settled) {
                    settled = true;
                    try {
                        ws.close();
                    } catch {}
                    reject(new Error('连接本地局域网服务端超时。'));
                }
            }, 5000);

            ws.onopen = () => {
                if (settled) return;
                settled = true;
                window.clearTimeout(openTimer);
                this.relayKeepaliveTimer = window.setInterval(() => {
                    if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN) {
                        try {
                            this.relayWs.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
                        } catch {}
                    }
                }, 15000);
                resolve(ws);
            };

            ws.onmessage = (event) => {
                this.handleRelaySocketMessage(String(event.data));
            };

            ws.onerror = () => {
                if (!settled) {
                    settled = true;
                    window.clearTimeout(openTimer);
                    reject(new Error('无法连接到本地局域网服务端 /ws/lan。'));
                }
            };

            ws.onclose = () => {
                if (!settled) {
                    settled = true;
                    window.clearTimeout(openTimer);
                    reject(new Error('本地局域网中继连接已关闭。'));
                }
                if (this.relayWs === ws) {
                    this.handleRelaySocketClosed();
                }
            };
        });
    }

    private handleRelaySocketMessage(raw: string): void {
        let msg: any;
        try {
            msg = JSON.parse(raw);
        }
        catch {
            return;
        }
        if (!msg || typeof msg !== 'object') {
            return;
        }

        if (msg.type === 'ws_relay_error') {
            const errMsg = String(msg.message || '局域网中继加入失败。');
            if (this.pendingRelayJoin) {
                const pending = this.pendingRelayJoin;
                this.pendingRelayJoin = undefined;
                window.clearTimeout(pending.timer);
                pending.reject(new Error(errMsg));
            }
            this.log('error', errMsg);
            return;
        }

        if (msg.type === 'ws_room_peers' || msg.type === 'ws_peer_joined') {
            if (msg.roomId && this.roomId && msg.roomId !== this.roomId) {
                return;
            }
            const peers: LanPeerIdentity[] = Array.isArray(msg.peers) ? msg.peers : [];
            this.syncRelayPeers(peers);
            if (msg.type === 'ws_peer_joined' && msg.peer?.id && msg.peer.id !== this.self.id) {
                this.log('info', `${msg.peer.name} 已通过局域网高速中继加入房间。`);
            }
            if (this.pendingRelayJoin) {
                const pending = this.pendingRelayJoin;
                this.pendingRelayJoin = undefined;
                window.clearTimeout(pending.timer);
                pending.resolve();
            }
            this.dispatchSnapshot();
            return;
        }

        if (msg.type === 'ws_peer_left') {
            if (msg.roomId && this.roomId && msg.roomId !== this.roomId) {
                return;
            }
            if (msg.peerId && msg.peerId !== this.self.id) {
                this.removePeer(String(msg.peerId), msg.reason === 'left' ? 'left' : 'disconnect');
            }
            return;
        }

        if (msg.type === 'ws_relay_envelope') {
            if (msg.roomId && this.roomId && msg.roomId !== this.roomId) {
                return;
            }
            const fromPeerId = String(msg.fromPeerId || '');
            let context = this.directLinks.get(fromPeerId);
            if (!context && fromPeerId && fromPeerId !== this.self.id) {
                const knownPeer = this.members.get(fromPeerId) ?? { id: fromPeerId, name: '局域网玩家' };
                context = this.ensureRelayPeerLink(knownPeer);
            }
            if (context && msg.envelope && typeof msg.envelope === 'object') {
                this.handleEnvelopeObject(context, msg.envelope as ControlEnvelope);
            }
        }
    }

    private syncRelayPeers(peers: LanPeerIdentity[]): void {
        const activeIds = new Set<string>();
        peers.forEach((peer) => {
            if (!peer?.id) return;
            activeIds.add(peer.id);
            if (peer.id === this.self.id) {
                this.members.set(this.self.id, { ...this.self });
                return;
            }
            this.members.set(peer.id, { id: peer.id, name: peer.name });
            this.ensureRelayPeerLink(peer);
        });
        for (const [peerId, link] of Array.from(this.directLinks.entries())) {
            if (link.transport === 'ws-relay' && !activeIds.has(peerId)) {
                this.linksByKey.delete(link.key);
                this.directLinks.delete(peerId);
                this.members.delete(peerId);
            }
        }
    }

    private ensureRelayPeerLink(peer: LanPeerIdentity): LinkContext {
        const existing = this.directLinks.get(peer.id);
        if (existing) {
            existing.peer = { id: peer.id, name: peer.name };
            if (existing.transport === 'ws-relay') {
                existing.status = 'connected';
            }
            return existing;
        }
        const context: LinkContext = {
            key: `ws-relay:${peer.id}`,
            transport: 'ws-relay',
            peer: { id: peer.id, name: peer.name },
            role: 'ws-relay',
            status: 'connected',
        };
        this.linksByKey.set(context.key, context);
        this.directLinks.set(peer.id, context);
        return context;
    }

    private handleRelaySocketClosed(): void {
        if (this.relayKeepaliveTimer !== undefined) {
            window.clearInterval(this.relayKeepaliveTimer);
            this.relayKeepaliveTimer = undefined;
        }
        this.relayWs = undefined;
        this.relayRoomId = undefined;
        if (this.pendingRelayJoin) {
            const pending = this.pendingRelayJoin;
            this.pendingRelayJoin = undefined;
            window.clearTimeout(pending.timer);
            pending.reject(new Error('与局域网服务端的连接已断开。'));
        }
        let removedAny = false;
        for (const [peerId, link] of Array.from(this.directLinks.entries())) {
            if (link.transport === 'ws-relay') {
                this.linksByKey.delete(link.key);
                this.directLinks.delete(peerId);
                this.members.delete(peerId);
                removedAny = true;
            }
        }
        if (removedAny) {
            this.log('warn', '局域网中继连接断开，远程玩家已离线。');
            this.dispatchSnapshot();
        }
    }

    private closeRelaySocket(sendLeave: boolean): void {
        if (this.relayKeepaliveTimer !== undefined) {
            window.clearInterval(this.relayKeepaliveTimer);
            this.relayKeepaliveTimer = undefined;
        }
        if (this.pendingRelayJoin) {
            const pending = this.pendingRelayJoin;
            this.pendingRelayJoin = undefined;
            window.clearTimeout(pending.timer);
            pending.reject(new Error('已取消加入局域网房间。'));
        }
        const ws = this.relayWs;
        this.relayWs = undefined;
        this.relayRoomId = undefined;
        if (ws) {
            if (sendLeave && ws.readyState === WebSocket.OPEN) {
                try {
                    ws.send(JSON.stringify({ type: 'ws_room_leave' }));
                } catch {}
            }
            ws.onclose = null;
            ws.onmessage = null;
            ws.onerror = null;
            try {
                ws.close();
            } catch {}
        }
    }

    async createRoomInvite(): Promise<void> {
        this.ensureRoom();
        this.disposePendingInvite();

        const context = this.createOutgoingLink(undefined, 'inviter');
        const inviteId = generateId();
        this.pendingInvite = {
            inviteId,
            context,
        };

        this.log('info', '正在生成邀请二维码...');
        const pc = context.pc!;
        await pc.setLocalDescription(await pc.createOffer());
        await this.waitForIceGatheringComplete(pc);
        this.logLinkDiagnostics(context, '邀请 Offer');

        const packet: LanInvitePacket = {
            version: 1,
            kind: 'invite',
            roomId: this.roomId!,
            inviteId,
            inviter: { ...this.self },
            description: pc.localDescription!,
        };

        this.activeQrPayload = {
            kind: 'invite',
            text: await encodeLanQrPacket(packet),
            title: '邀请二维码',
            description: '让新玩家扫描这张二维码，加入当前房间。',
        };
        this.log('info', '邀请二维码已生成，等待对方回传加入响应。');
        this.dispatchSnapshot();
    }

    async importPayload(payloadText: string): Promise<void> {
        const packet = await decodeLanQrPacket(payloadText);

        if (packet.kind === 'invite') {
            await this.acceptInvite(packet);
            return;
        }

        await this.acceptJoinResponse(packet);
    }

    async sendChat(text: string): Promise<void> {
        const normalizedText = text.trim();
        if (!normalizedText) {
            return;
        }
        if (!this.directLinks.size) {
            throw new Error('当前还没有直连玩家，无法发送房间消息。');
        }

        const envelope: ControlEnvelope = {
            type: 'chat',
            roomId: this.roomId!,
            from: { ...this.self },
            text: normalizedText,
            timestamp: Date.now(),
        };
        this.broadcastEnvelope(envelope);
        this.onChat.dispatch(this, {
            from: { ...this.self },
            text: normalizedText,
            timestamp: envelope.timestamp,
        });
    }

    broadcastAppMessage(payload: unknown, excludedPeerId?: string): void {
        if (!this.roomId) {
            throw new Error('当前还没有局域网房间。');
        }
        const envelope: ControlEnvelope = {
            type: 'app-message',
            roomId: this.roomId,
            from: { ...this.self },
            payload,
        };
        this.broadcastEnvelope(envelope, excludedPeerId);
    }

    sendAppMessage(peerId: string, payload: unknown): void {
        if (!this.roomId) {
            throw new Error('当前还没有局域网房间。');
        }
        this.sendDirectEnvelope(peerId, {
            type: 'app-message',
            roomId: this.roomId,
            from: { ...this.self },
            payload,
        });
    }

    leaveRoom(): void {
        if (this.isInRoom()) {
            this.broadcastEnvelope({
                type: 'member-leave',
                roomId: this.roomId!,
                peerId: this.self.id,
                reason: 'left',
            });
        }
        this.reset();
    }

    reset(): void {
        this.disposePendingInvite();
        this.closeRelaySocket(true);
        Array.from(this.linksByKey.values()).forEach((context) => this.disposeLink(context));
        this.linksByKey.clear();
        this.directLinks.clear();
        this.roomId = undefined;
        this.members.clear();
        this.members.set(this.self.id, { ...this.self });
        this.activeQrPayload = undefined;
        this.dispatchSnapshot();
    }

    private isInRoom(): boolean {
        return Boolean(this.roomId);
    }

    private ensureRoom(): void {
        if (!this.roomId) {
            this.roomId = generateShortCode();
            this.members.set(this.self.id, { ...this.self });
            this.log('info', `已创建局域网房间 ${this.roomId}。`);
        }
    }

    private createSnapshot(): LanMeshSnapshot {
        const members = Array.from(this.members.values())
            .map((member) => {
                const directLink = this.directLinks.get(member.id);
                return {
                    ...member,
                    isSelf: member.id === this.self.id,
                    isDirect: member.id === this.self.id || Boolean(directLink),
                    status: member.id === this.self.id
                        ? 'self'
                        : !directLink
                            ? 'known'
                            : directLink.status === 'connected'
                                ? 'connected'
                                : 'connecting',
                } satisfies LanMemberSnapshot;
            })
            .sort((left, right) => {
                if (left.isSelf) {
                    return -1;
                }
                if (right.isSelf) {
                    return 1;
                }
                return left.name.localeCompare(right.name, 'zh-Hans-CN');
            });

        const hasWsRelay = Boolean(this.relayRoomId && this.relayWs && this.relayWs.readyState === WebSocket.OPEN)
            || Array.from(this.directLinks.values()).some((link) => link.transport === 'ws-relay');
        const hasWebRtc = Array.from(this.directLinks.values()).some((link) => link.transport === 'webrtc');

        return {
            self: { ...this.self },
            roomId: this.roomId,
            isInRoom: this.isInRoom(),
            roomReady: this.directLinks.size > 0,
            directPeerCount: Array.from(this.directLinks.values()).filter((context) => context.status === 'connected').length,
            transportMode: hasWsRelay ? 'ws-relay' : hasWebRtc ? 'webrtc' : 'idle',
            members,
            activeQrPayloadText: this.activeQrPayload?.text ?? '',
            activeQrPayloadKind: this.activeQrPayload?.kind,
            activeQrPayloadTitle: this.activeQrPayload?.title,
            activeQrPayloadDescription: this.activeQrPayload?.description,
        };
    }

    private dispatchSnapshot(): void {
        this.onSnapshotChange.dispatch(this, this.createSnapshot());
    }

    private createOutgoingLink(peer: LanPeerIdentity | undefined, role: LinkRole): LinkContext {
        const pc = createPeerConnection();
        const context: LinkContext = {
            key: generateId(),
            transport: 'webrtc',
            peer,
            pc,
            role,
            status: 'connecting',
        };
        this.linksByKey.set(context.key, context);
        if (peer) {
            this.directLinks.set(peer.id, context);
        }
        this.bindPeerEvents(context);
        this.attachDataChannel(context, pc.createDataChannel('ra2-lan-room', {
            ordered: true,
        }));
        this.dispatchSnapshot();
        return context;
    }

    private createIncomingLink(peer: LanPeerIdentity, role: LinkRole): LinkContext {
        const pc = createPeerConnection();
        const context: LinkContext = {
            key: generateId(),
            transport: 'webrtc',
            peer,
            pc,
            role,
            status: 'connecting',
        };
        this.linksByKey.set(context.key, context);
        this.directLinks.set(peer.id, context);
        this.bindPeerEvents(context);
        pc.ondatachannel = (event) => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            this.attachDataChannel(context, event.channel);
        };
        this.dispatchSnapshot();
        return context;
    }

    private bindPeerEvents(context: LinkContext): void {
        const { pc } = context;
        if (!pc) {
            return;
        }

        pc.addEventListener('connectionstatechange', () => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
                this.handleLinkClosed(context, pc.connectionState === 'closed' ? 'left' : 'disconnect');
                return;
            }
            this.dispatchSnapshot();
        });
        pc.addEventListener('icecandidateerror', (event) => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            const address = 'address' in event && typeof event.address === 'string' ? ` ${event.address}` : '';
            this.log('warn', `${context.peer?.name ?? '未知玩家'} 的 ICE 候选采集报错${address}：${event.errorText || 'unknown error'}。`);
        });
    }

    private attachDataChannel(context: LinkContext, channel: RTCDataChannel): void {
        context.channel = channel;
        channel.binaryType = 'arraybuffer';

        channel.addEventListener('open', () => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            context.status = 'connected';
            if (context.peer) {
                this.members.set(context.peer.id, { ...context.peer });
            }
            this.handleLinkOpened(context);
            this.dispatchSnapshot();
        });

        channel.addEventListener('close', () => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            this.handleLinkClosed(context, 'disconnect');
        });

        channel.addEventListener('error', () => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            this.log('error', `${context.peer?.name ?? '未知玩家'} 的数据通道发生错误。`);
        });

        channel.addEventListener('message', (event) => {
            if (!this.linksByKey.has(context.key)) {
                return;
            }
            this.handleChannelMessage(context, event.data);
        });
    }

    private async acceptInvite(packet: LanInvitePacket): Promise<void> {
        if (this.roomId && this.members.size > 1) {
            throw new Error('你已经在一个局域网房间里，无法再扫描其他房间邀请码。');
        }

        this.reset();
        this.roomId = packet.roomId;
        this.members.set(this.self.id, { ...this.self });
        this.members.set(packet.inviter.id, packet.inviter);

        const context = this.createIncomingLink(packet.inviter, 'joiner');
        const pc = context.pc!;
        this.log('info', `正在加入房间 ${packet.roomId}，等待生成响应二维码...`);

        await pc.setRemoteDescription(packet.description);
        await pc.setLocalDescription(await pc.createAnswer());
        await this.waitForIceGatheringComplete(pc);
        this.logLinkDiagnostics(context, '加入 Answer');

        const response: LanJoinResponsePacket = {
            version: 1,
            kind: 'join-response',
            roomId: packet.roomId,
            inviteId: packet.inviteId,
            inviterPeerId: packet.inviter.id,
            joiner: { ...this.self },
            description: pc.localDescription!,
        };

        this.activeQrPayload = {
            kind: 'join-response',
            text: await encodeLanQrPacket(response),
            title: '加入响应二维码',
            description: `让 ${packet.inviter.name} 扫描这张二维码，完成你的入房。`,
        };
        this.dispatchSnapshot();
    }

    private async acceptJoinResponse(packet: LanJoinResponsePacket): Promise<void> {
        if (!this.pendingInvite) {
            throw new Error('当前没有等待中的邀请二维码。');
        }
        if (packet.inviterPeerId !== this.self.id || packet.inviteId !== this.pendingInvite.inviteId) {
            throw new Error('这个加入响应不属于当前邀请二维码。');
        }

        const { context } = this.pendingInvite;
        context.peer = packet.joiner;
        this.directLinks.set(packet.joiner.id, context);
        this.members.set(packet.joiner.id, packet.joiner);
        this.log('info', `正在接入 ${packet.joiner.name}...`);
        await context.pc!.setRemoteDescription(packet.description);
        this.pendingInvite = undefined;
        this.activeQrPayload = undefined;
        this.dispatchSnapshot();
    }

    private handleLinkOpened(context: LinkContext): void {
        if (!context.peer || !this.roomId) {
            return;
        }

        this.sendDirectEnvelope(context.peer.id, {
            type: 'hello',
            roomId: this.roomId,
            self: { ...this.self },
            members: this.getMemberList(),
        });

        if (context.role === 'inviter') {
            this.log('info', `${context.peer.name} 已加入房间，正在补齐与其他成员的直连。`);
            this.broadcastRoomSync();
            Array.from(this.directLinks.values())
                .filter((link) => link.peer && link.peer.id !== context.peer!.id && link.status === 'connected')
                .forEach((link) => {
                    this.sendDirectEnvelope(link.peer!.id, {
                        type: 'member-join',
                        roomId: this.roomId!,
                        member: context.peer!,
                    });
                    this.sendDirectEnvelope(link.peer!.id, {
                        type: 'mesh-connect-request',
                        roomId: this.roomId!,
                        target: context.peer!,
                    });
                });
        }

        if (context.role === 'joiner') {
            this.activeQrPayload = undefined;
            this.log('info', '已接入房间，等待其他成员自动补齐直连。');
        }

        if (context.role === 'mesh-offerer' || context.role === 'mesh-answerer') {
            this.log('info', `已和 ${context.peer.name} 建立直连。`);
            this.broadcastRoomSync();
        }
    }

    private handleLinkClosed(context: LinkContext, reason: 'left' | 'disconnect'): void {
        if (!this.linksByKey.has(context.key)) {
            return;
        }

        this.linksByKey.delete(context.key);
        context.status = 'closed';

        if (context.peer) {
            this.directLinks.delete(context.peer.id);
            if (this.members.delete(context.peer.id)) {
                this.log(reason === 'left' ? 'info' : 'warn', `${context.peer.name} 已离开房间。`);
            }
        }

        this.disposeLink(context);
        this.broadcastRoomSync();
        this.dispatchSnapshot();
    }

    private handleChannelMessage(context: LinkContext, data: string | ArrayBuffer | Blob): void {
        if (typeof data === 'string') {
            this.handleEnvelopeText(context, data);
            return;
        }
        if (data instanceof ArrayBuffer) {
            this.handleEnvelopeText(context, new TextDecoder().decode(new Uint8Array(data)));
            return;
        }
        if (typeof Blob !== 'undefined' && data instanceof Blob) {
            data.text().then((text) => this.handleEnvelopeText(context, text)).catch((error) => {
                this.log('warn', `读取联机消息失败：${(error as Error).message}`);
            });
        }
    }

    private handleEnvelopeText(context: LinkContext, text: string): void {
        let payload: ControlEnvelope | undefined;
        try {
            payload = JSON.parse(text) as ControlEnvelope;
        }
        catch {
            payload = undefined;
        }

        if (!payload || typeof payload !== 'object') {
            this.log('warn', '收到了无法识别的房间消息。');
            return;
        }

        this.handleEnvelopeObject(context, payload);
    }

    private handleEnvelopeObject(context: LinkContext, payload: ControlEnvelope): void {
        switch (payload.type) {
            case 'hello':
                this.mergeMembers(payload.self, ...payload.members);
                this.dispatchSnapshot();
                return;
            case 'room-sync':
                this.mergeMembers(...payload.members);
                this.dispatchSnapshot();
                return;
            case 'member-join':
                this.members.set(payload.member.id, payload.member);
                this.log('info', `${payload.member.name} 已进入房间。`);
                this.dispatchSnapshot();
                return;
            case 'member-leave':
                if (payload.peerId !== this.self.id) {
                    this.removePeer(payload.peerId, payload.reason);
                }
                return;
            case 'mesh-connect-request':
                this.handleMeshConnectRequest(context, payload.target).catch((error) => {
                    this.log('warn', `为 ${payload.target.name} 发起直连失败：${(error as Error).message}`);
                });
                return;
            case 'relay-signal':
                this.handleRelaySignal(context, payload).catch((error) => {
                    this.log('warn', `处理转发信令失败：${(error as Error).message}`);
                });
                return;
            case 'chat':
                this.onChat.dispatch(this, {
                    from: payload.from,
                    text: payload.text,
                    timestamp: payload.timestamp,
                });
                return;
            case 'app-message':
                this.onAppMessage.dispatch(this, {
                    from: payload.from,
                    payload: payload.payload,
                    timestamp: Date.now(),
                });
                return;
            default:
                this.log('warn', '收到了未知类型的联机控制消息。');
        }
    }

    private async handleMeshConnectRequest(relayContext: LinkContext, target: LanPeerIdentity): Promise<void> {
        if (!relayContext.peer || target.id === this.self.id || this.directLinks.has(target.id)) {
            return;
        }

        this.members.set(target.id, target);
        const context = this.createOutgoingLink(target, 'mesh-offerer');
        const pc = context.pc!;
        await pc.setLocalDescription(await pc.createOffer());
        await this.waitForIceGatheringComplete(pc);
        this.logLinkDiagnostics(context, `对 ${target.name} 的 mesh Offer`);

        this.sendDirectEnvelope(relayContext.peer.id, {
            type: 'relay-signal',
            roomId: this.roomId!,
            source: { ...this.self },
            targetPeerId: target.id,
            signalType: 'offer',
            description: pc.localDescription!,
        });
    }

    private async handleRelaySignal(relayContext: LinkContext, payload: Extract<ControlEnvelope, { type: 'relay-signal' }>): Promise<void> {
        if (!relayContext.peer) {
            return;
        }

        if (payload.targetPeerId !== this.self.id) {
            this.sendDirectEnvelope(payload.targetPeerId, payload);
            return;
        }

        this.members.set(payload.source.id, payload.source);

        if (payload.signalType === 'offer') {
            if (this.directLinks.has(payload.source.id)) {
                return;
            }
            const context = this.createIncomingLink(payload.source, 'mesh-answerer');
            const pc = context.pc!;
            await pc.setRemoteDescription(payload.description);
            await pc.setLocalDescription(await pc.createAnswer());
            await this.waitForIceGatheringComplete(pc);
            this.logLinkDiagnostics(context, `对 ${payload.source.name} 的 mesh Answer`);

            this.sendDirectEnvelope(relayContext.peer.id, {
                type: 'relay-signal',
                roomId: this.roomId!,
                source: { ...this.self },
                targetPeerId: payload.source.id,
                signalType: 'answer',
                description: pc.localDescription!,
            });
            return;
        }

        const existingLink = this.directLinks.get(payload.source.id);
        if (!existingLink || !existingLink.pc) {
            throw new Error(`没有找到 ${payload.source.name} 的待完成直连。`);
        }
        await existingLink.pc.setRemoteDescription(payload.description);
    }

    private mergeMembers(...members: LanPeerIdentity[]): void {
        members.forEach((member) => {
            this.members.set(member.id, member);
        });
    }

    private removePeer(peerId: string, reason: 'left' | 'disconnect'): void {
        const member = this.members.get(peerId);
        this.members.delete(peerId);
        const link = this.directLinks.get(peerId);
        if (link) {
            this.linksByKey.delete(link.key);
            this.directLinks.delete(peerId);
            this.disposeLink(link);
        }
        if (member) {
            this.log(reason === 'left' ? 'info' : 'warn', `${member.name} 已离开房间。`);
        }
        this.dispatchSnapshot();
    }

    private getMemberList(): LanPeerIdentity[] {
        return Array.from(this.members.values()).map((member) => ({ ...member }));
    }

    private broadcastRoomSync(): void {
        if (!this.roomId || !this.directLinks.size) {
            this.dispatchSnapshot();
            return;
        }
        this.broadcastEnvelope({
            type: 'room-sync',
            roomId: this.roomId,
            members: this.getMemberList(),
        });
    }

    private broadcastEnvelope(envelope: ControlEnvelope, excludedPeerId?: string): void {
        const connectedLinks = Array.from(this.directLinks.values())
            .filter((context) => context.peer && context.peer.id !== excludedPeerId && context.status === 'connected');
        const hasRelayTarget = connectedLinks.some((context) => context.transport === 'ws-relay');
        if (hasRelayTarget) {
            if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN && this.relayRoomId) {
                try {
                    this.relayWs.send(JSON.stringify({
                        type: 'ws_relay_envelope',
                        roomId: this.relayRoomId,
                        excludedPeerId,
                        envelope,
                    }));
                }
                catch (error) {
                    this.log('warn', `通过局域网中继广播消息失败：${(error as Error).message}`);
                }
            }
            else {
                this.log('warn', '局域网中继通道未就绪，无法广播消息。');
            }
        }
        connectedLinks
            .filter((context) => context.transport === 'webrtc')
            .forEach((context) => {
                try {
                    this.safeSend(context, envelope);
                }
                catch (error) {
                    this.log('warn', `向 ${context.peer?.name ?? '未知玩家'} 发送联机消息失败：${(error as Error).message}`);
                    this.handleLinkClosed(context, 'disconnect');
                }
            });
    }

    private sendDirectEnvelope(peerId: string, envelope: ControlEnvelope): void {
        const context = this.directLinks.get(peerId);
        if (!context) {
            throw new Error(`没有到 ${peerId} 的直连通道。`);
        }
        try {
            this.safeSend(context, envelope);
        }
        catch (error) {
            this.log('warn', `向 ${context.peer?.name ?? peerId} 发送联机消息失败：${(error as Error).message}`);
            if (context.transport === 'webrtc') {
                this.handleLinkClosed(context, 'disconnect');
            }
            throw error;
        }
    }

    private safeSend(context: LinkContext, envelope: ControlEnvelope): void {
        if (context.transport === 'ws-relay') {
            if (!this.relayWs || this.relayWs.readyState !== WebSocket.OPEN || !this.relayRoomId || !context.peer) {
                throw new Error(`和 ${context.peer?.name ?? '未知玩家'} 的局域网中继通道尚未打开。`);
            }
            this.relayWs.send(JSON.stringify({
                type: 'ws_relay_envelope',
                roomId: this.relayRoomId,
                targetPeerId: context.peer.id,
                envelope,
            }));
            return;
        }
        if (!context.channel || context.channel.readyState !== 'open') {
            throw new Error(`和 ${context.peer?.name ?? '未知玩家'} 的数据通道尚未打开。`);
        }
        context.channel.send(JSON.stringify(envelope));
    }

    private async waitForIceGatheringComplete(pc: RTCPeerConnection): Promise<void> {
        if (pc.iceGatheringState === 'complete') {
            return;
        }

        await new Promise<void>((resolve, reject) => {
            const timeoutId = window.setTimeout(() => {
                cleanup();
                reject(new Error('ICE 候选收集超时，请稍后重试。'));
            }, ICE_GATHER_TIMEOUT_MILLIS);

            const handleChange = () => {
                if (pc.iceGatheringState === 'complete') {
                    cleanup();
                    resolve();
                }
            };

            const cleanup = () => {
                clearTimeout(timeoutId);
                pc.removeEventListener('icegatheringstatechange', handleChange);
            };

            pc.addEventListener('icegatheringstatechange', handleChange);
        });
    }

    private disposePendingInvite(): void {
        if (!this.pendingInvite) {
            return;
        }
        this.disposeLink(this.pendingInvite.context);
        this.linksByKey.delete(this.pendingInvite.context.key);
        this.pendingInvite = undefined;
    }

    private disposeLink(context: LinkContext): void {
        try {
            context.channel?.close();
        }
        catch {
        }
        try {
            context.pc?.close();
        }
        catch {
        }
    }

    private log(level: LanMeshLogEntry['level'], text: string): void {
        this.onLog.dispatch(this, {
            level,
            text,
            timestamp: Date.now(),
        });
    }

    private logLinkDiagnostics(context: LinkContext, label: string): void {
        if (!context.pc) {
            return;
        }
        const summary = summarizeSdpCandidates(context.pc.localDescription);
        this.log('info', `${label} 候选情况：${formatSdpCandidateSummary(summary)}。`);
        const warning = getSdpCandidateWarning(summary);
        if (warning) {
            this.log('warn', warning);
        }
    }
}
