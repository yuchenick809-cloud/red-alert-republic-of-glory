import { GameEngine } from '../engine/GameEngine';
import { generateMap } from '../engine/MapGenerator';
import { CAMPAIGN_MISSIONS } from '../shared/campaigns';
import {
  BUILDINGS,
  UNITS,
  canFactionBuildDef,
  hasPrerequisites,
} from '../shared/catalog';
import { FACTION_COLORS, SIM_DT } from '../shared/constants';
import { CAMP_INFO, COUNTRIES, COUNTRY_LIST, getCampOfCountry } from '../shared/factions';
import { MAPS, MAP_LIST } from '../shared/maps';
import type {
  AIDifficulty,
  BuildTab,
  CampId,
  CountryId,
  GameConfig,
  GameModeId,
  LobbyPlayerSlot,
  PlayerCommand,
  RoomState,
  RoomSummary,
  StateSnapshot,
  SuperweaponType,
  TileData,
} from '../shared/types';
import { AudioEngine } from './AudioEngine';
import { cameoGenerator } from './CameoGenerator';
import { InputController } from './InputController';
import { MinimapRenderer } from './MinimapRenderer';
import { NetworkClient } from './NetworkClient';
import { IsometricRenderer } from './Renderer3D';

type ScreenName = 'menu' | 'skirmish' | 'campaign' | 'lan_browser' | 'lan_room' | 'codex' | 'playing';

const GAME_MODE_LABELS: Record<GameModeId, { name: string; desc: string }> = {
  battle: { name: '常规作战', desc: '经典红警遭遇战：采集矿石、攀升科技、建造海陆空军团与超武摧毁敌军。' },
  ffa: { name: '自由交战 (FFA)', desc: '无固定同盟，所有指挥官各自为战，混战至最后一人！' },
  naval: { name: '海战模式', desc: '海岛制海权争夺：船坞、驱逐舰、宙斯盾、航母、无畏战舰与两栖登陆决胜！' },
  meatgrinder: { name: '肉搏战 (步兵战)', desc: '禁用重型进攻战车与空军，解放军、美国大兵、狙击手、尤里与防塔血拼到底！' },
  superweapon: { name: '超级武器竞赛', desc: '开局 $30,000 巨额军费 + 超级武器充能速度翻倍，核弹与闪电风暴漫天对轰！' },
  unholy: { name: '生死斗 (三基地车!)', desc: '红警经典模式！开局同时赠送中国 + 盟军 + 苏军三辆基地车，全科技自由混搭！' },
  campaign: { name: '经典战役', desc: '共和国之辉单人剧情战役关卡。' },
};

export class RedAlertApp {
  private root: HTMLElement;
  private screen: ScreenName = 'menu';
  private audio = new AudioEngine();

  // Skirmish setup state
  private skirmishConfig: GameConfig;
  private playerName = `指挥官_${Math.floor(100 + Math.random() * 899)}`;

  // LAN state
  private net: NetworkClient;
  private lanConnected = false;
  private lanUrls: string[] = [];
  private lanRooms: RoomSummary[] = [];
  private discoveredServers: Array<{ name: string; url: string; rooms: number }> = [];
  private currentRoom: RoomState | null = null;
  private myLanSlotIndex = -1;
  private lanError = '';
  private customServerAddr = '';

  // Active Game Runtime
  private isMultiplayerGame = false;
  private localEngine: GameEngine | null = null;
  private activeConfig: GameConfig | null = null;
  private localPlayerId = 'p1';
  private latestSnapshot: StateSnapshot | null = null;
  private clientTiles: TileData[] = [];
  private renderer: IsometricRenderer | null = null;
  private minimap: MinimapRenderer | null = null;
  private input: InputController | null = null;
  private activeTab: BuildTab = 'structures';
  private hoveredDefId: string | null = null;
  private chatLog: Array<{ sender: string; color: string; text: string }> = [];
  private processedAlertIds = new Set<number>();
  private processedEffectIds = new Set<number>();
  private lastAlertPos: { x: number; y: number } | null = null;
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private simAccumulator = 0;
  private lastUiSyncTs = 0;
  private victoryShown = false;
  private codexFilter: CampId | 'all' = 'china';
  private lastBuildGridKey = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.skirmishConfig = this.createDefaultSkirmishConfig();

    this.net = new NetworkClient({
      onConnected: (_id, lanUrls, discovered) => {
        this.lanConnected = true;
        this.lanUrls = lanUrls;
        this.discoveredServers = discovered;
        this.lanError = '';
        if (this.screen === 'lan_browser' || this.screen === 'lan_room') this.renderScreen();
      },
      onDisconnected: () => {
        this.lanConnected = false;
        if (this.screen === 'lan_browser' || this.screen === 'lan_room') {
          this.lanError = '与局域网服务器断开连接';
          this.renderScreen();
        }
      },
      onRoomList: (rooms, discovered) => {
        this.lanRooms = rooms;
        this.discoveredServers = discovered;
        if (this.screen === 'lan_browser') this.renderScreen();
      },
      onRoomState: (room, slotIdx) => {
        this.currentRoom = room;
        this.myLanSlotIndex = slotIdx;
        this.screen = 'lan_room';
        this.renderScreen();
      },
      onGameStarted: (config, yourPlayerId, initialSnapshot) => {
        this.startMultiplayerSession(config, yourPlayerId, initialSnapshot);
      },
      onSnapshot: (snap) => {
        this.applyNetworkSnapshot(snap);
      },
      onChat: (sender, color, text) => {
        this.chatLog.push({ sender, color, text });
        if (this.chatLog.length > 30) this.chatLog.shift();
        this.updateChatOverlay();
      },
      onError: (msg) => {
        this.lanError = msg;
        if (this.screen === 'lan_browser' || this.screen === 'lan_room') this.renderScreen();
      },
      onPing: (ms) => {
        const el = document.getElementById('hud-ping');
        if (el) el.textContent = `${ms}ms`;
      },
    });

    this.renderScreen();
  }

  private createDefaultSkirmishConfig(): GameConfig {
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
          id: 'p1',
          name: '指挥官 (你)',
          isAI: false,
          aiDifficulty: 'medium',
          country: 'china',
          colorIndex: 0,
          team: 1,
          spawnIndex: -1,
          ready: true,
          isHost: true,
        },
        {
          slotIndex: 1,
          id: 'ai-1',
          name: '冷酷AI (盟军)',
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

  // ============================================================
  // SCREEN RENDERING ROUTER
  // ============================================================
  private renderScreen(): void {
    if (this.screen !== 'playing') {
      this.teardownGameLoop();
    }

    if (this.screen === 'menu') this.renderMainMenu();
    else if (this.screen === 'skirmish') this.renderSkirmishSetup();
    else if (this.screen === 'campaign') this.renderCampaignScreen();
    else if (this.screen === 'lan_browser') this.renderLanBrowser();
    else if (this.screen === 'lan_room') this.renderLanRoom();
    else if (this.screen === 'codex') this.renderCodex();
  }

  private renderMainMenu(): void {
    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-hero">
          <div class="ra-logo-box">
            <div class="ra-logo-star">★ ★ ★</div>
            <h1 class="ra-logo-title">红色警戒2：共和国之辉 HD</h1>
            <div class="ra-logo-sub">RED ALERT 2 : REPUBLIC OF GLORY — CROSS-PLATFORM LAN EDITION</div>
            <div style="margin-top:12px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
              <span class="ra-badge">中国 / 盟军 / 苏军 10大国家</span>
              <span class="ra-badge">7张原版经典地图</span>
              <span class="ra-badge">Windows ↔ Mac 局域网跨机联机</span>
              <span class="ra-badge">45+ 兵种 & 全部超级武器</span>
            </div>
          </div>

          <div class="ra-menu-grid">
            <button class="ra-menu-card" id="btn-skirmish">
              <h3>⚔ 单人遭遇战</h3>
              <p>自选中国/盟军/苏军 10 国与 7 张原版经典地图（冰天雪地、乡村乐、海岛战争等），支持 1~7 名 AI、常规/海战/生死斗三基地车/超武竞赛等全部模式。</p>
            </button>

            <button class="ra-menu-card" id="btn-lan">
              <h3>🌐 局域网跨机对战</h3>
              <p>支持 Windows 与 Mac 跨系统同局域网联机！房主一键建房，同 Wi-Fi 好友浏览器直连无需安装，支持真人+AI混战、团队结盟与实时局内聊天。</p>
            </button>

            <button class="ra-menu-card" id="btn-campaign">
              <h3>★ 共和国之辉战役</h3>
              <p>5 关经典中国剧情任务战役（保卫疆土、钢铁都市、海峡风暴、冰天雪地大反击、共和国之辉），含战术简报与总部增援！</p>
            </button>

            <button class="ra-menu-card" id="btn-codex">
              <h3>📖 兵种装备百科</h3>
              <p>查阅中国解放军、天启坦克、光棱坦克、幻影坦克、基洛夫空艇、航空母舰、核弹、闪电风暴等全图鉴数据及红警快捷键说明。</p>
            </button>
          </div>

          <div style="display:flex; gap:12px; align-items:center; color:var(--ra-muted); font-size:12px;">
            <span>操作提示：左键框选 | 右键移动/攻击/驻军/占领 | D 部署/展开基地车 | Q/W/E/R 切建造栏 | 滚轮缩放 | 中键拖拽/方向键移屏</span>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-skirmish')!.onclick = () => {
      this.audio.playSfx('click');
      this.screen = 'skirmish';
      this.renderScreen();
    };
    document.getElementById('btn-lan')!.onclick = () => {
      this.audio.playSfx('click');
      this.screen = 'lan_browser';
      this.lanError = '';
      if (!this.lanConnected) this.net.connect(undefined, this.playerName);
      else this.net.send({ type: 'list_rooms' });
      this.renderScreen();
    };
    document.getElementById('btn-campaign')!.onclick = () => {
      this.audio.playSfx('click');
      this.screen = 'campaign';
      this.renderScreen();
    };
    document.getElementById('btn-codex')!.onclick = () => {
      this.audio.playSfx('click');
      this.screen = 'codex';
      this.renderScreen();
    };
  }

  // ============================================================
  // SKIRMISH LOBBY
  // ============================================================
  private renderSkirmishSetup(): void {
    const cfg = this.skirmishConfig;
    const map = MAPS[cfg.mapId] ?? MAPS.arctic_circle;

    const slotsHtml = cfg.players
      .map((slot, idx) => {
        const cOptions = COUNTRY_LIST.map(
          (c) => `<option value="${c.id}" ${c.id === slot.country ? 'selected' : ''}>${c.emblem} ${c.name} (${CAMP_INFO[c.camp].name.slice(0, 2)})</option>`
        ).join('');
        const colOptions = FACTION_COLORS.map(
          (c, i) => `<option value="${i}" ${i === slot.colorIndex ? 'selected' : ''}>${c.name}</option>`
        ).join('');
        const teamOpts = [0, 1, 2, 3, 4]
          .map((t) => `<option value="${t}" ${t === slot.team ? 'selected' : ''}>${t === 0 ? '无队伍' : `队伍 ${String.fromCharCode(64 + t)}`}</option>`)
          .join('');
        const diffOpts = slot.isAI
          ? `<select class="ra-select slot-diff" data-idx="${idx}">
              <option value="easy" ${slot.aiDifficulty === 'easy' ? 'selected' : ''}>简单 AI</option>
              <option value="medium" ${slot.aiDifficulty === 'medium' ? 'selected' : ''}>中等 AI</option>
              <option value="brutal" ${slot.aiDifficulty === 'brutal' ? 'selected' : ''}>冷酷 AI</option>
            </select>`
          : `<span class="ra-badge" style="text-align:center;">玩家本人</span>`;

        return `
          <div class="ra-slot-row" style="border-left: 4px solid ${FACTION_COLORS[slot.colorIndex % FACTION_COLORS.length].hex};">
            <strong style="font-size:13px;">${slot.isAI ? `🤖 电脑 ${idx}` : `★ ${slot.name}`}</strong>
            <select class="ra-select slot-country" data-idx="${idx}">${cOptions}</select>
            <select class="ra-select slot-color" data-idx="${idx}">${colOptions}</select>
            <select class="ra-select slot-team" data-idx="${idx}">${teamOpts}</select>
            ${diffOpts}
            ${idx > 0 ? `<button class="ra-btn slot-del" data-idx="${idx}" style="padding:4px 8px;">✕</button>` : `<span></span>`}
          </div>
        `;
      })
      .join('');

    const mapOpts = MAP_LIST.map(
      (m) => `<option value="${m.id}" ${m.id === cfg.mapId ? 'selected' : ''}>${m.name} (${m.nameEn} · 最多${m.maxPlayers}人)</option>`
    ).join('');

    const modeOpts = (['battle', 'ffa', 'naval', 'meatgrinder', 'superweapon', 'unholy'] as GameModeId[])
      .map((m) => `<option value="${m}" ${m === cfg.mode ? 'selected' : ''}>${GAME_MODE_LABELS[m].name}</option>`)
      .join('');

    const selectedCountry = COUNTRIES[cfg.players[0].country];

    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-topbar">
          <h2>⚔ 单人遭遇战配置 — SKIRMISH</h2>
          <div style="display:flex; gap:10px;">
            <button class="ra-btn" id="btn-back-menu">← 返回主菜单</button>
            <button class="ra-btn ra-btn-primary" id="btn-start-skirmish" style="padding:8px 24px; font-size:15px;">▶ 开始战斗</button>
          </div>
        </div>

        <div class="ra-lobby-wrap">
          <div class="ra-panel">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <h3 style="margin:0; color:var(--ra-gold);">参战阵营与玩家位 (${cfg.players.length} / ${map.maxPlayers})</h3>
              <button class="ra-btn" id="btn-add-ai" ${cfg.players.length >= map.maxPlayers ? 'disabled' : ''}>+ 添加电脑 AI</button>
            </div>
            ${slotsHtml}
            <div style="margin-top:14px; padding:10px 12px; background:rgba(255,213,79,0.07); border:1px solid rgba(255,213,79,0.28); border-radius:4px;">
              <div style="font-size:13px; font-weight:700; color:var(--ra-gold);">${selectedCountry.emblem} 已选国家：${selectedCountry.name} — 专属：${selectedCountry.specialUnitOrBuilding}</div>
              <div style="font-size:12px; color:#cfd8dc; margin-top:4px;">${selectedCountry.bonusDesc}</div>
            </div>
          </div>

          <div class="ra-panel">
            <h3 style="margin:0 0 10px; color:var(--ra-gold);">战场地图与规则设置</h3>

            <label style="font-size:12px; color:var(--ra-muted);">作战模式</label>
            <select id="cfg-mode" class="ra-select" style="width:100%; margin:4px 0 6px;">${modeOpts}</select>
            <div style="font-size:12px; color:#b0bec5; margin-bottom:12px;">${GAME_MODE_LABELS[cfg.mode].desc}</div>

            <label style="font-size:12px; color:var(--ra-muted);">经典战场地图</label>
            <select id="cfg-map" class="ra-select" style="width:100%; margin:4px 0 6px;">${mapOpts}</select>
            <div style="font-size:12px; color:#b0bec5; padding:8px; background:rgba(0,0,0,0.28); border-left:3px solid ${map.previewAccent}; border-radius:3px; margin-bottom:12px;">
              ${map.description}
            </div>

            <div class="ra-rule-grid">
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">初始资金</label>
                <select id="cfg-credits" class="ra-select" style="width:100%; margin-top:3px;">
                  ${[5000, 10000, 15000, 20000, 30000, 50000].map((v) => `<option value="${v}" ${v === cfg.startingCredits ? 'selected' : ''}>$${v.toLocaleString()}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">初始部队数</label>
                <select id="cfg-units" class="ra-select" style="width:100%; margin-top:3px;">
                  ${[0, 2, 4, 6, 10].map((v) => `<option value="${v}" ${v === cfg.unitCount ? 'selected' : ''}>${v} 支先遣部队</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">游戏速度 (1-6)</label>
                <select id="cfg-speed" class="ra-select" style="width:100%; margin-top:3px;">
                  ${[1, 2, 3, 4, 5, 6].map((v) => `<option value="${v}" ${v === cfg.gameSpeed ? 'selected' : ''}>${v} 档 ${v === 3 ? '(标准)' : v === 6 ? '(极速)' : ''}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="ra-rule-grid" style="margin-top:14px;">
              <label class="ra-check-label"><input type="checkbox" id="cfg-short" ${cfg.shortGame ? 'checked' : ''} /> 快速游戏 (建筑全毁即负)</label>
              <label class="ra-check-label"><input type="checkbox" id="cfg-sw" ${cfg.superweapons ? 'checked' : ''} /> 开启超级武器</label>
              <label class="ra-check-label"><input type="checkbox" id="cfg-repack" ${cfg.mcvRepacks ? 'checked' : ''} /> 基地可重新部署</label>
              <label class="ra-check-label"><input type="checkbox" id="cfg-crates" ${cfg.crates ? 'checked' : ''} /> 随机战场宝箱</label>
              <label class="ra-check-label"><input type="checkbox" id="cfg-fog" ${cfg.fogOfWar ? 'checked' : ''} /> 战争迷雾</label>
              <label class="ra-check-label"><input type="checkbox" id="cfg-allybuild" ${cfg.buildOffAlly ? 'checked' : ''} /> 允许盟友基地旁建造</label>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-back-menu')!.onclick = () => {
      this.screen = 'menu';
      this.renderScreen();
    };
    document.getElementById('btn-add-ai')!.onclick = () => {
      if (cfg.players.length >= map.maxPlayers) return;
      const idx = cfg.players.length;
      const defaultCountries: CountryId[] = ['usa', 'russia', 'france', 'iraq', 'korea', 'germany', 'libya', 'china'];
      cfg.players.push({
        slotIndex: idx,
        id: `ai-${Date.now()}-${idx}`,
        name: `电脑 AI ${idx}`,
        isAI: true,
        aiDifficulty: 'medium',
        country: defaultCountries[idx % defaultCountries.length],
        colorIndex: idx % FACTION_COLORS.length,
        team: cfg.mode === 'ffa' ? 0 : (idx % 2) + 1,
        spawnIndex: -1,
        ready: true,
      });
      this.renderScreen();
    };

    document.querySelectorAll<HTMLSelectElement>('.slot-country').forEach((el) => {
      el.onchange = () => {
        cfg.players[Number(el.dataset.idx)].country = el.value as CountryId;
        this.renderScreen();
      };
    });
    document.querySelectorAll<HTMLSelectElement>('.slot-color').forEach((el) => {
      el.onchange = () => {
        cfg.players[Number(el.dataset.idx)].colorIndex = Number(el.value);
        this.renderScreen();
      };
    });
    document.querySelectorAll<HTMLSelectElement>('.slot-team').forEach((el) => {
      el.onchange = () => {
        cfg.players[Number(el.dataset.idx)].team = Number(el.value);
      };
    });
    document.querySelectorAll<HTMLSelectElement>('.slot-diff').forEach((el) => {
      el.onchange = () => {
        cfg.players[Number(el.dataset.idx)].aiDifficulty = el.value as AIDifficulty;
      };
    });
    document.querySelectorAll<HTMLButtonElement>('.slot-del').forEach((el) => {
      el.onclick = () => {
        cfg.players.splice(Number(el.dataset.idx), 1);
        cfg.players.forEach((p, i) => (p.slotIndex = i));
        this.renderScreen();
      };
    });

    (document.getElementById('cfg-mode') as HTMLSelectElement).onchange = (e) => {
      cfg.mode = (e.target as HTMLSelectElement).value as GameModeId;
      if (cfg.mode === 'naval') cfg.mapId = 'island_war';
      this.renderScreen();
    };
    (document.getElementById('cfg-map') as HTMLSelectElement).onchange = (e) => {
      cfg.mapId = (e.target as HTMLSelectElement).value;
      const m = MAPS[cfg.mapId];
      if (cfg.players.length > m.maxPlayers) cfg.players.length = m.maxPlayers;
      this.renderScreen();
    };
    (document.getElementById('cfg-credits') as HTMLSelectElement).onchange = (e) => {
      cfg.startingCredits = Number((e.target as HTMLSelectElement).value);
    };
    (document.getElementById('cfg-units') as HTMLSelectElement).onchange = (e) => {
      cfg.unitCount = Number((e.target as HTMLSelectElement).value);
    };
    (document.getElementById('cfg-speed') as HTMLSelectElement).onchange = (e) => {
      cfg.gameSpeed = Number((e.target as HTMLSelectElement).value);
    };
    (document.getElementById('cfg-short') as HTMLInputElement).onchange = (e) => (cfg.shortGame = (e.target as HTMLInputElement).checked);
    (document.getElementById('cfg-sw') as HTMLInputElement).onchange = (e) => (cfg.superweapons = (e.target as HTMLInputElement).checked);
    (document.getElementById('cfg-repack') as HTMLInputElement).onchange = (e) => (cfg.mcvRepacks = (e.target as HTMLInputElement).checked);
    (document.getElementById('cfg-crates') as HTMLInputElement).onchange = (e) => (cfg.crates = (e.target as HTMLInputElement).checked);
    (document.getElementById('cfg-fog') as HTMLInputElement).onchange = (e) => (cfg.fogOfWar = (e.target as HTMLInputElement).checked);
    (document.getElementById('cfg-allybuild') as HTMLInputElement).onchange = (e) => (cfg.buildOffAlly = (e.target as HTMLInputElement).checked);

    document.getElementById('btn-start-skirmish')!.onclick = () => {
      this.audio.unlock();
      this.audio.playSfx('build_place');
      const finalCfg: GameConfig = { ...cfg, seed: Math.floor(Math.random() * 1000000) };
      this.startSingleplayerSession(finalCfg, cfg.players[0].id);
    };
  }

  // ============================================================
  // CAMPAIGN SCREEN
  // ============================================================
  private renderCampaignScreen(): void {
    const cards = CAMPAIGN_MISSIONS.map(
      (m) => `
      <div class="ra-panel" style="display:flex; flex-direction:column; justify-content:space-between; gap:10px; border-top:3px solid var(--ra-crimson-bright);">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h3 style="margin:0; color:var(--ra-gold);">${m.title}</h3>
            <span class="ra-badge">${MAPS[m.mapId]?.name ?? m.mapId} · ${m.aiDifficulty.toUpperCase()}</span>
          </div>
          <div style="font-size:12px; color:#90a4ae; margin:2px 0 8px;">${m.subtitle} — 敌军：${COUNTRIES[m.enemyCountry].name}</div>
          <p style="font-size:13px; color:#dce3ec; line-height:1.55; margin:0 0 10px;">${m.briefing}</p>
          <div style="font-size:12px; color:#80d8ff;">
            ${m.objectives.map((o) => `<div>▪ ${o.text}</div>`).join('')}
          </div>
        </div>
        <button class="ra-btn ra-btn-primary launch-camp" data-id="${m.id}">★ 执行任务 (初始资金 $${m.startingCredits.toLocaleString()})</button>
      </div>
    `
    ).join('');

    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-topbar">
          <h2>★ 共和国之辉 — 经典中国战役</h2>
          <button class="ra-btn" id="btn-back-menu">← 返回主菜单</button>
        </div>
        <div style="max-width:1120px; width:100%; margin:20px auto; padding:0 18px 28px; display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:16px;">
          ${cards}
        </div>
      </div>
    `;

    document.getElementById('btn-back-menu')!.onclick = () => {
      this.screen = 'menu';
      this.renderScreen();
    };
    document.querySelectorAll<HTMLButtonElement>('.launch-camp').forEach((btn) => {
      btn.onclick = () => {
        const m = CAMPAIGN_MISSIONS.find((x) => x.id === btn.dataset.id)!;
        const cfg: GameConfig = {
          mode: 'campaign',
          campaignId: m.id,
          mapId: m.mapId,
          startingCredits: m.startingCredits,
          unitCount: 5,
          gameSpeed: 3,
          shortGame: true,
          superweapons: true,
          mcvRepacks: true,
          crates: true,
          fogOfWar: true,
          buildOffAlly: true,
          seed: m.index * 9991,
          players: [
            { slotIndex: 0, id: 'p1', name: '中国指挥官', isAI: false, aiDifficulty: 'medium', country: m.playerCountry, colorIndex: 0, team: 1, spawnIndex: 0, ready: true },
            { slotIndex: 1, id: 'ai-enemy', name: `敌军主力 (${COUNTRIES[m.enemyCountry].name})`, isAI: true, aiDifficulty: m.aiDifficulty, country: m.enemyCountry, colorIndex: 1, team: 2, spawnIndex: 1, ready: true },
          ],
        };
        this.audio.unlock();
        this.startSingleplayerSession(cfg, 'p1');
      };
    });
  }

  // ============================================================
  // LAN MULTIPLAYER BROWSER & ROOM (WINDOWS ↔ MAC CROSS-PLATFORM!)
  // ============================================================
  private renderLanBrowser(): void {
    const shareUrls = this.lanUrls.length > 0 ? this.lanUrls : [window.location.origin];
    const roomsHtml =
      this.lanRooms.length === 0
        ? `<div style="padding:26px; text-align:center; color:var(--ra-muted);">当前局域网暂无活跃房间，点击右侧「创建联机房间」开始吧！</div>`
        : this.lanRooms
            .map(
              (r) => `
            <div class="ra-slot-row" style="grid-template-columns:1.5fr 1fr 0.9fr 0.7fr auto;">
              <div>
                <strong>${r.name}</strong>
                <div style="font-size:11px; color:var(--ra-muted);">房主：${r.hostName}</div>
              </div>
              <span>${MAPS[r.mapId]?.name ?? r.mapId}</span>
              <span>${GAME_MODE_LABELS[r.mode]?.name ?? r.mode}</span>
              <span>${r.playerCount} / ${r.maxPlayers}</span>
              <button class="ra-btn ra-btn-primary join-room-btn" data-id="${r.roomId}" ${r.status !== 'lobby' ? 'disabled' : ''}>
                ${r.status === 'lobby' ? '加入房间' : '对战中'}
              </button>
            </div>
          `
            )
            .join('');

    const discoveredHtml =
      this.discoveredServers.length > 0
        ? `<div style="margin-top:12px;">
            <div style="font-size:12px; color:var(--ra-gold); margin-bottom:6px;">📡 局域网自动发现的其他服务器 (UDP 广播)：</div>
            ${this.discoveredServers
              .map(
                (s) => `<div class="ra-slot-row" style="grid-template-columns:1fr 1fr auto;">
                  <span>${s.name}</span>
                  <span class="ra-lan-url">${s.url}</span>
                  <button class="ra-btn jump-server" data-url="${s.url}">打开连接</button>
                </div>`
              )
              .join('')}
          </div>`
        : '';

    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-topbar">
          <h2>🌐 局域网跨机联机大厅 — WINDOWS ↔ MAC</h2>
          <div style="display:flex; gap:10px; align-items:center;">
            <span class="ra-badge" style="color:${this.lanConnected ? '#69f0ae' : '#ff5252'};">${this.lanConnected ? '● 已连接联机服务端' : '○ 未连接服务端'}</span>
            <button class="ra-btn" id="btn-back-menu">← 返回主菜单</button>
          </div>
        </div>

        <div style="max-width:1160px; width:100%; margin:18px auto; padding:0 18px 24px;">
          <div class="ra-lan-banner">
            <div>
              <div style="font-weight:700; color:#80d8ff; font-size:14px;">💻 跨机联机指引（Windows 与 Mac 完美互通，好友无需安装任何软件！）</div>
              <div style="font-size:12px; color:#cfd8dc; margin-top:4px;">同局域网/Wi-Fi 下的 Windows 或 Mac 电脑，在浏览器输入下方任意局域网地址即可秒进大厅联机：</div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              ${shareUrls.map((u) => `<span class="ra-lan-url">${u}</span>`).join('')}
              <button class="ra-btn ra-btn-gold" id="btn-copy-url">📋 复制联机地址</button>
            </div>
          </div>

          ${this.lanError ? `<div style="padding:10px 14px; background:rgba(211,47,47,0.2); border:1px solid #ef5350; border-radius:5px; margin-bottom:12px; font-size:13px; color:#ff8a80;">⚠ ${this.lanError}</div>` : ''}

          <div class="ra-lobby-wrap" style="margin:0; padding:0;">
            <div class="ra-panel">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h3 style="margin:0; color:var(--ra-gold);">局域网房间列表</h3>
                <button class="ra-btn" id="btn-refresh-rooms">🔄 刷新房间</button>
              </div>
              ${roomsHtml}
              ${discoveredHtml}
            </div>

            <div class="ra-panel" style="display:flex; flex-direction:column; gap:12px;">
              <h3 style="margin:0; color:var(--ra-gold);">指挥官昵称与建房</h3>
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">你的指挥官昵称</label>
                <input id="lan-name" class="ra-input" style="width:100%; margin-top:4px;" value="${this.playerName}" />
              </div>
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">新建房间名称</label>
                <input id="lan-room-name" class="ra-input" style="width:100%; margin-top:4px;" value="共和国之辉 冰天雪地对战" />
              </div>
              <button class="ra-btn ra-btn-primary" id="btn-create-room" ${!this.lanConnected ? 'disabled' : ''}>➕ 创建局域网对战房间</button>

              <hr style="border:none; border-top:1px solid #323a48; margin:4px 0;" />
              <div>
                <label style="font-size:12px; color:var(--ra-muted);">手动直连其他局域网房主 IP（例：192.168.1.105:3000）</label>
                <div style="display:flex; gap:6px; margin-top:4px;">
                  <input id="lan-custom-ip" class="ra-input" style="flex:1;" placeholder="192.168.x.x:3000" value="${this.customServerAddr}" />
                  <button class="ra-btn" id="btn-connect-ip">连接</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-back-menu')!.onclick = () => {
      this.screen = 'menu';
      this.renderScreen();
    };
    document.getElementById('btn-copy-url')!.onclick = () => {
      navigator.clipboard?.writeText(shareUrls[0]).catch(() => {});
      const btn = document.getElementById('btn-copy-url')!;
      btn.textContent = '✓ 已复制！发给好友吧';
      setTimeout(() => (btn.textContent = '📋 复制联机地址'), 2000);
    };
    document.getElementById('btn-refresh-rooms')!.onclick = () => {
      if (this.lanConnected) this.net.send({ type: 'list_rooms' });
      else this.net.connect(undefined, this.playerName);
    };
    document.getElementById('btn-create-room')!.onclick = () => {
      this.playerName = (document.getElementById('lan-name') as HTMLInputElement).value.trim() || this.playerName;
      const roomName = (document.getElementById('lan-room-name') as HTMLInputElement).value.trim() || '红警联机房';
      this.net.createRoom(roomName, this.playerName);
    };
    document.getElementById('btn-connect-ip')!.onclick = () => {
      const addr = (document.getElementById('lan-custom-ip') as HTMLInputElement).value.trim();
      if (!addr) return;
      this.customServerAddr = addr;
      const clean = addr.replace(/^https?:\/\//, '').replace(/^wss?:\/\//, '');
      this.net.connect(`ws://${clean}/ws`, this.playerName);
    };
    document.querySelectorAll<HTMLButtonElement>('.join-room-btn').forEach((btn) => {
      btn.onclick = () => {
        this.playerName = (document.getElementById('lan-name') as HTMLInputElement).value.trim() || this.playerName;
        this.net.joinRoom(btn.dataset.id!, this.playerName);
      };
    });
    document.querySelectorAll<HTMLButtonElement>('.jump-server').forEach((btn) => {
      btn.onclick = () => {
        window.location.href = btn.dataset.url!;
      };
    });
  }

  private renderLanRoom(): void {
    const room = this.currentRoom;
    if (!room) {
      this.screen = 'lan_browser';
      this.renderScreen();
      return;
    }

    const isHost = room.hostId === this.net.clientId;
    const cfg = room.config;
    const map = MAPS[cfg.mapId] ?? MAPS.arctic_circle;

    const slotsHtml = cfg.players
      .map((slot, idx) => {
        const canEdit = isHost || idx === this.myLanSlotIndex;
        const cOpts = COUNTRY_LIST.map(
          (c) => `<option value="${c.id}" ${c.id === slot.country ? 'selected' : ''}>${c.emblem} ${c.name}</option>`
        ).join('');
        const colOpts = FACTION_COLORS.map(
          (c, i) => `<option value="${i}" ${i === slot.colorIndex ? 'selected' : ''}>${c.name}</option>`
        ).join('');
        const teamOpts = [0, 1, 2, 3, 4]
          .map((t) => `<option value="${t}" ${t === slot.team ? 'selected' : ''}>${t === 0 ? '自由' : `队伍${String.fromCharCode(64 + t)}`}</option>`)
          .join('');
        return `
          <div class="ra-slot-row" style="border-left:4px solid ${FACTION_COLORS[slot.colorIndex % FACTION_COLORS.length].hex};">
            <div>
              <strong>${slot.isHost ? '👑 ' : slot.isAI ? '🤖 ' : '👤 '}${slot.name}</strong>
              <span style="font-size:11px; margin-left:6px; color:${slot.ready ? '#69f0ae' : '#ffb300'};">${slot.ready ? '已就绪' : '准备中'}</span>
            </div>
            <select class="ra-select lan-slot-country" data-idx="${idx}" ${!canEdit ? 'disabled' : ''}>${cOpts}</select>
            <select class="ra-select lan-slot-color" data-idx="${idx}" ${!canEdit ? 'disabled' : ''}>${colOpts}</select>
            <select class="ra-select lan-slot-team" data-idx="${idx}" ${!canEdit ? 'disabled' : ''}>${teamOpts}</select>
            ${slot.isAI && isHost
              ? `<select class="ra-select lan-slot-diff" data-idx="${idx}">
                  <option value="easy" ${slot.aiDifficulty === 'easy' ? 'selected' : ''}>简单</option>
                  <option value="medium" ${slot.aiDifficulty === 'medium' ? 'selected' : ''}>中等</option>
                  <option value="brutal" ${slot.aiDifficulty === 'brutal' ? 'selected' : ''}>冷酷</option>
                </select>`
              : `<span style="font-size:11px; color:var(--ra-muted);">${slot.isAI ? slot.aiDifficulty : '真人玩家'}</span>`}
            ${isHost && !slot.isHost ? `<button class="ra-btn lan-slot-del" data-idx="${idx}" style="padding:4px 8px;">✕</button>` : '<span></span>'}
          </div>
        `;
      })
      .join('');

    const chatHtml = room.chat
      .slice(-14)
      .map((c) => `<div style="font-size:12px; margin-bottom:4px;"><strong style="color:${c.color};">${c.sender}:</strong> ${escapeHtml(c.text)}</div>`)
      .join('');

    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-topbar">
          <h2>🌐 联机房间：${escapeHtml(room.name)}</h2>
          <div style="display:flex; gap:10px;">
            <button class="ra-btn" id="btn-leave-room">← 离开房间</button>
            ${!isHost ? `<button class="ra-btn ra-btn-gold" id="btn-toggle-ready">✓ 切换准备状态</button>` : ''}
            ${isHost ? `<button class="ra-btn ra-btn-primary" id="btn-lan-start" style="padding:8px 22px;">▶ 全体出击！开始联机对战</button>` : ''}
          </div>
        </div>

        <div style="max-width:1240px; width:100%; margin:14px auto; padding:0 18px;">
          <div class="ra-lan-banner">
            <span style="font-size:13px;">让局域网内的 Windows / Mac 好友浏览器访问：${(room.lanUrls.length ? room.lanUrls : [window.location.origin]).map((u) => `<span class="ra-lan-url">${u}</span>`).join(' ')}</span>
          </div>

          <div class="ra-lobby-wrap" style="margin:0; padding:0;">
            <div class="ra-panel">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h3 style="margin:0; color:var(--ra-gold);">作战席位 (${cfg.players.length} / ${map.maxPlayers})</h3>
                ${isHost ? `<button class="ra-btn" id="btn-lan-add-ai" ${cfg.players.length >= map.maxPlayers ? 'disabled' : ''}>+ 添加 AI</button>` : ''}
              </div>
              ${slotsHtml}

              <div style="margin-top:14px; background:#0d1016; border:1px solid #323a48; border-radius:4px; padding:10px;">
                <div style="height:120px; overflow-y:auto; margin-bottom:8px;">${chatHtml || '<div style="color:var(--ra-muted); font-size:12px;">房间聊天频道已开启...</div>'}</div>
                <div style="display:flex; gap:6px;">
                  <input id="lan-chat-input" class="ra-input" style="flex:1;" placeholder="输入聊天内容按回车发送..." />
                  <button class="ra-btn" id="btn-lan-chat-send">发送</button>
                </div>
              </div>
            </div>

            <div class="ra-panel">
              <h3 style="margin:0 0 10px; color:var(--ra-gold);">房间规则 ${isHost ? '(房主可改)' : '(仅房主可改)'}</h3>
              <label style="font-size:12px; color:var(--ra-muted);">作战模式</label>
              <select id="lan-cfg-mode" class="ra-select" style="width:100%; margin:4px 0 10px;" ${!isHost ? 'disabled' : ''}>
                ${(['battle', 'ffa', 'naval', 'meatgrinder', 'superweapon', 'unholy'] as GameModeId[]).map((m) => `<option value="${m}" ${m === cfg.mode ? 'selected' : ''}>${GAME_MODE_LABELS[m].name}</option>`).join('')}
              </select>

              <label style="font-size:12px; color:var(--ra-muted);">战场地图</label>
              <select id="lan-cfg-map" class="ra-select" style="width:100%; margin:4px 0 8px;" ${!isHost ? 'disabled' : ''}>
                ${MAP_LIST.map((m) => `<option value="${m.id}" ${m.id === cfg.mapId ? 'selected' : ''}>${m.name} (最多${m.maxPlayers}人)</option>`).join('')}
              </select>
              <div style="font-size:12px; color:#b0bec5; margin-bottom:12px;">${map.description}</div>

              <div class="ra-rule-grid">
                <div>
                  <label style="font-size:12px; color:var(--ra-muted);">初始资金</label>
                  <select id="lan-cfg-credits" class="ra-select" style="width:100%;" ${!isHost ? 'disabled' : ''}>
                    ${[5000, 10000, 15000, 20000, 30000, 50000].map((v) => `<option value="${v}" ${v === cfg.startingCredits ? 'selected' : ''}>$${v.toLocaleString()}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label style="font-size:12px; color:var(--ra-muted);">游戏速度</label>
                  <select id="lan-cfg-speed" class="ra-select" style="width:100%;" ${!isHost ? 'disabled' : ''}>
                    ${[1, 2, 3, 4, 5, 6].map((v) => `<option value="${v}" ${v === cfg.gameSpeed ? 'selected' : ''}>${v} 档</option>`).join('')}
                  </select>
                </div>
                <label class="ra-check-label"><input type="checkbox" id="lan-cfg-sw" ${cfg.superweapons ? 'checked' : ''} ${!isHost ? 'disabled' : ''} /> 超级武器</label>
                <label class="ra-check-label"><input type="checkbox" id="lan-cfg-crates" ${cfg.crates ? 'checked' : ''} ${!isHost ? 'disabled' : ''} /> 随机宝箱</label>
                <label class="ra-check-label"><input type="checkbox" id="lan-cfg-fog" ${cfg.fogOfWar ? 'checked' : ''} ${!isHost ? 'disabled' : ''} /> 战争迷雾</label>
                <label class="ra-check-label"><input type="checkbox" id="lan-cfg-short" ${cfg.shortGame ? 'checked' : ''} ${!isHost ? 'disabled' : ''} /> 快速游戏</label>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-leave-room')!.onclick = () => {
      this.net.leaveRoom();
      this.currentRoom = null;
      this.screen = 'lan_browser';
      this.net.send({ type: 'list_rooms' });
      this.renderScreen();
    };
    document.getElementById('btn-toggle-ready')?.addEventListener('click', () => this.net.toggleReady());
    document.getElementById('btn-lan-start')?.addEventListener('click', () => {
      this.audio.unlock();
      this.net.startGame();
    });
    document.getElementById('btn-lan-add-ai')?.addEventListener('click', () => this.net.addAI());

    const sendChat = () => {
      const inp = document.getElementById('lan-chat-input') as HTMLInputElement;
      const text = inp.value.trim();
      if (!text) return;
      this.net.sendLobbyChat(text);
      inp.value = '';
    };
    document.getElementById('btn-lan-chat-send')!.onclick = sendChat;
    (document.getElementById('lan-chat-input') as HTMLInputElement).onkeydown = (e) => {
      if (e.key === 'Enter') sendChat();
    };

    document.querySelectorAll<HTMLSelectElement>('.lan-slot-country').forEach((el) => {
      el.onchange = () => this.net.updateSlot(Number(el.dataset.idx), { country: el.value as CountryId });
    });
    document.querySelectorAll<HTMLSelectElement>('.lan-slot-color').forEach((el) => {
      el.onchange = () => this.net.updateSlot(Number(el.dataset.idx), { colorIndex: Number(el.value) });
    });
    document.querySelectorAll<HTMLSelectElement>('.lan-slot-team').forEach((el) => {
      el.onchange = () => this.net.updateSlot(Number(el.dataset.idx), { team: Number(el.value) });
    });
    document.querySelectorAll<HTMLSelectElement>('.lan-slot-diff').forEach((el) => {
      el.onchange = () => this.net.updateSlot(Number(el.dataset.idx), { aiDifficulty: el.value as AIDifficulty });
    });
    document.querySelectorAll<HTMLButtonElement>('.lan-slot-del').forEach((el) => {
      el.onclick = () => this.net.removeSlot(Number(el.dataset.idx));
    });

    if (isHost) {
      (document.getElementById('lan-cfg-mode') as HTMLSelectElement).onchange = (e) =>
        this.net.updateConfig({ mode: (e.target as HTMLSelectElement).value as GameModeId });
      (document.getElementById('lan-cfg-map') as HTMLSelectElement).onchange = (e) =>
        this.net.updateConfig({ mapId: (e.target as HTMLSelectElement).value });
      (document.getElementById('lan-cfg-credits') as HTMLSelectElement).onchange = (e) =>
        this.net.updateConfig({ startingCredits: Number((e.target as HTMLSelectElement).value) });
      (document.getElementById('lan-cfg-speed') as HTMLSelectElement).onchange = (e) =>
        this.net.updateConfig({ gameSpeed: Number((e.target as HTMLSelectElement).value) });
      (document.getElementById('lan-cfg-sw') as HTMLInputElement).onchange = (e) =>
        this.net.updateConfig({ superweapons: (e.target as HTMLInputElement).checked });
      (document.getElementById('lan-cfg-crates') as HTMLInputElement).onchange = (e) =>
        this.net.updateConfig({ crates: (e.target as HTMLInputElement).checked });
      (document.getElementById('lan-cfg-fog') as HTMLInputElement).onchange = (e) =>
        this.net.updateConfig({ fogOfWar: (e.target as HTMLInputElement).checked });
      (document.getElementById('lan-cfg-short') as HTMLInputElement).onchange = (e) =>
        this.net.updateConfig({ shortGame: (e.target as HTMLInputElement).checked });
    }
  }

  // ============================================================
  // CODEX & HOTKEYS SCREEN
  // ============================================================
  private renderCodex(): void {
    const unitList = Object.values(UNITS).filter((u) => this.codexFilter === 'all' || u.camps.includes(this.codexFilter));
    const bldList = Object.values(BUILDINGS).filter(
      (b) => !b.isTechNeutral && (this.codexFilter === 'all' || b.camps.includes(this.codexFilter))
    );

    this.root.innerHTML = `
      <div class="ra-screen">
        <div class="ra-topbar">
          <h2>📖 共和国之辉 — 全兵种建筑百科 & 快捷键指南</h2>
          <button class="ra-btn" id="btn-back-menu">← 返回主菜单</button>
        </div>
        <div style="max-width:1200px; width:100%; margin:16px auto; padding:0 18px 28px;">
          <div class="ra-panel" style="margin-bottom:16px;">
            <strong style="color:var(--ra-gold);">经典红警 2 操作快捷键：</strong>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; margin-top:8px; font-size:12.5px; color:#cfd8dc;">
              <div><code>左键 / 拖拽</code>：选中或框选部队（双击同屏全选同类）</div>
              <div><code>右键</code>：移动 / 攻击 / 工程师占领 / 进驻民房 / 集结点</div>
              <div><code>D</code>：部署解放军/大兵沙袋、辐射工兵、展开或收起基地车</div>
              <div><code>A + 左键</code>：攻击移动 (Attack-Move)</div>
              <div><code>Ctrl + 左键/右键</code>：强制攻击地面或桥梁</div>
              <div><code>S / G / X</code>：停止 / 警戒 / 散开躲碾压</div>
              <div><code>Q / W / E / R</code>：切换 主建筑/防御/步兵/战车 建造栏</div>
              <div><code>Ctrl+1~9 / 1~9</code>：部队编队与快速切队</div>
              <div><code>H / 空格</code>：镜头回基地 / 跳转至最新警报点</div>
              <div><code>方向键 / 中键拖拽 / 滚轮</code>：移动地图视野与缩放</div>
            </div>
          </div>

          <div style="display:flex; gap:8px; margin-bottom:14px;">
            ${(['china', 'allies', 'soviets', 'all'] as const)
              .map(
                (f) => `<button class="ra-btn ${this.codexFilter === f ? 'ra-btn-primary' : ''} codex-tab" data-f="${f}">
                  ${f === 'all' ? '全部阵营' : CAMP_INFO[f].name}
                </button>`
              )
              .join('')}
          </div>

          <h3 style="color:var(--ra-gold); margin:10px 0;">作战单位 (${unitList.length})</h3>
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(290px, 1fr)); gap:10px; margin-bottom:20px;">
            ${unitList
              .map((u) => {
                const thumbColor = this.codexFilter === 'allies' ? '#1e88e5' : this.codexFilter === 'soviets' ? '#c62828' : '#e53935';
                const img = cameoGenerator.getCameo(u.id, thumbColor, this.codexFilter === 'all' ? u.camps[0] : this.codexFilter);
                return `
              <div class="ra-panel" style="padding:10px; border-left:4px solid ${u.iconColor}; display:flex; gap:10px; align-items:flex-start;">
                ${img ? `<img src="${img}" style="width:76px; height:56px; border-radius:4px; border:1px solid #485364; flex-shrink:0; object-fit:cover;" />` : ''}
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong>${u.name}</strong>
                    <span style="color:var(--ra-gold); font-family:monospace;">$${u.cost}</span>
                  </div>
                  <div style="font-size:11px; color:var(--ra-muted); margin:2px 0 4px;">HP:${u.maxHp} · 速度:${u.speed} · 护甲:${u.armor} ${u.weapon ? `· 火力:${u.weapon.damage}` : ''}</div>
                  <div style="font-size:11.5px; color:#d0d8e2; line-height:1.38;">${u.description}</div>
                </div>
              </div>
            `;
              })
              .join('')}
          </div>

          <h3 style="color:var(--ra-gold); margin:10px 0;">建筑与防御设施 (${bldList.length})</h3>
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(290px, 1fr)); gap:10px;">
            ${bldList
              .map((b) => {
                const thumbColor = this.codexFilter === 'allies' ? '#1e88e5' : this.codexFilter === 'soviets' ? '#c62828' : '#e53935';
                const img = cameoGenerator.getCameo(b.id, thumbColor, this.codexFilter === 'all' ? b.camps[0] : this.codexFilter);
                return `
              <div class="ra-panel" style="padding:10px; border-left:4px solid ${b.iconColor}; display:flex; gap:10px; align-items:flex-start;">
                ${img ? `<img src="${img}" style="width:76px; height:56px; border-radius:4px; border:1px solid #485364; flex-shrink:0; object-fit:cover;" />` : ''}
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong>${b.name}</strong>
                    <span style="color:var(--ra-gold); font-family:monospace;">$${b.cost}</span>
                  </div>
                  <div style="font-size:11px; color:var(--ra-muted); margin:2px 0 4px;">HP:${b.maxHp} · 电力:${b.power >= 0 ? `+${b.power}` : b.power} ${b.weapon ? `· 射程:${b.weapon.range}` : ''}</div>
                  <div style="font-size:11.5px; color:#d0d8e2; line-height:1.38;">${b.description}</div>
                </div>
              </div>
            `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-back-menu')!.onclick = () => {
      this.screen = 'menu';
      this.renderScreen();
    };
    document.querySelectorAll<HTMLButtonElement>('.codex-tab').forEach((btn) => {
      btn.onclick = () => {
        this.codexFilter = btn.dataset.f as CampId | 'all';
        this.renderScreen();
      };
    });
  }

  // ============================================================
  // GAMEPLAY SESSION STARTUP (SINGLEPLAYER & LAN MULTIPLAYER)
  // ============================================================
  private startSingleplayerSession(config: GameConfig, playerId: string): void {
    this.isMultiplayerGame = false;
    this.activeConfig = config;
    this.localPlayerId = playerId;
    this.localEngine = new GameEngine(config);
    this.clientTiles = this.localEngine.tiles;
    this.latestSnapshot = this.localEngine.createSnapshot(playerId, true);
    this.mountGameScreen();
  }

  private startMultiplayerSession(config: GameConfig, yourPlayerId: string, initialSnapshot: StateSnapshot): void {
    this.isMultiplayerGame = true;
    this.activeConfig = config;
    this.localPlayerId = yourPlayerId;
    this.localEngine = null;
    const gen = generateMap(config.mapId, config.seed);
    this.clientTiles = gen.tiles;
    this.latestSnapshot = initialSnapshot;
    this.applyOreDeltas(initialSnapshot.oreDeltas);
    this.mountGameScreen();
    this.decodeFogFromSnapshot(initialSnapshot);
  }

  private mountGameScreen(): void {
    this.screen = 'playing';
    this.victoryShown = false;
    this.processedAlertIds.clear();
    this.processedEffectIds.clear();
    this.chatLog = [];
    this.activeTab = 'structures';
    this.lastBuildGridKey = '';

    const cfg = this.activeConfig!;
    const map = MAPS[cfg.mapId] ?? MAPS.arctic_circle;

    this.root.innerHTML = `
      <div class="game-shell">
        <div class="game-viewport-wrap">
          <canvas id="game-canvas"></canvas>

          <div class="hud-top-left">
            <div class="hud-pill">
              <strong style="color:var(--ra-gold);">★ ${map.name}</strong>
              <span>${GAME_MODE_LABELS[cfg.mode]?.name ?? cfg.mode}</span>
              <span id="hud-clock" style="font-family:monospace; color:#80d8ff;">00:00</span>
              ${this.isMultiplayerGame ? `<span id="hud-ping" style="color:#69f0ae; font-family:monospace;">LAN</span>` : ''}
            </div>
            <div id="hud-sw-panel" style="display:flex; flex-direction:column; gap:5px;"></div>
            <div id="hud-campaign-panel"></div>
          </div>

          <div class="hud-bottom-left">
            <div id="hud-alerts" class="hud-alerts"></div>
            <div id="hud-selection" class="hud-selection-box">
              <strong style="color:var(--ra-gold);">指挥部已上线</strong> — 选中基地车按 <kbd>D</kbd> 或双击展开建造厂！
            </div>
            <div id="hud-chat-log" style="display:flex; flex-direction:column; gap:2px; font-size:12px;"></div>
            <div id="hud-chat-wrap" class="hud-chat-input-wrap" style="display:none;">
              <input id="hud-chat-input" class="ra-input" style="flex:1;" placeholder="输入消息回车发送 (Esc 取消)..." />
            </div>
          </div>
        </div>

        <aside class="ra-sidebar">
          <div class="sb-radar-frame">
            <canvas id="minimap-canvas" width="244" height="176"></canvas>
          </div>

          <div class="sb-credits-bar">
            <span style="font-size:11px; color:var(--ra-muted);">军费资金</span>
            <span id="sb-credits" class="sb-credits-num">$0</span>
          </div>

          <div class="sb-power-wrap">
            <span id="sb-power-label" style="white-space:nowrap; font-weight:700;">⚡ 0/0</span>
            <div class="sb-power-track"><div id="sb-power-fill" class="sb-power-fill" style="width:100%; background:#69f0ae;"></div></div>
          </div>

          <div class="sb-tools">
            <button class="sb-tool-btn" id="tool-repair" title="修理受损建筑">🔧 修理</button>
            <button class="sb-tool-btn" id="tool-sell" title="变卖建筑回收50%资金">💲 变卖</button>
            <button class="sb-tool-btn" id="tool-deploy" title="部署选中单位/展开基地车 (D)">⬇ 部署</button>
            <button class="sb-tool-btn" id="tool-attack" title="攻击移动 (A)">⚔ 攻移</button>
          </div>

          <div class="sb-tabs">
            <button class="sb-tab active" data-tab="structures">主建[Q]</button>
            <button class="sb-tab" data-tab="defenses">防御[W]</button>
            <button class="sb-tab" data-tab="infantry">步兵[E]</button>
            <button class="sb-tab" data-tab="vehicles">战车[R]</button>
          </div>

          <div id="sb-build-grid" class="sb-build-grid"></div>
          <div id="sb-tooltip" class="sb-tooltip">左键建造/放置 · Shift+左键排队5个 · 右键暂停/取消退款</div>

          <div class="sb-footer">
            <button class="ra-btn" id="btn-bgm" style="flex:1; padding:5px; font-size:11px;">🎵 音乐</button>
            <button class="ra-btn" id="btn-voice" style="flex:1; padding:5px; font-size:11px;">🔊 语音</button>
            <button class="ra-btn" id="btn-exit-game" style="flex:1; padding:5px; font-size:11px;">退出</button>
          </div>
        </aside>
      </div>
    `;

    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const mmCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
    this.renderer = new IsometricRenderer(canvas);
    this.renderer.setMap(map, this.clientTiles);
    this.minimap = new MinimapRenderer(mmCanvas);
    this.minimap.setMapSize(map.width, map.height);

    this.input = new InputController(this.renderer, this.minimap, this.audio, {
      getSnapshot: () => this.latestSnapshot,
      getLocalPlayerId: () => this.localPlayerId,
      canPlaceLocally: (defId, tx, ty) => this.checkPlacementValid(defId, tx, ty),
      dispatchCommand: (cmd) => this.dispatchCommand(cmd),
      setActiveTab: (tab) => {
        this.activeTab = tab;
        this.refreshSidebarUI();
      },
      onModeChanged: () => this.refreshSidebarUI(),
      focusChat: () => this.openChatInput(),
      jumpToLastAlert: () => {
        if (this.lastAlertPos && this.renderer) {
          this.renderer.centerOnTile(this.lastAlertPos.x, this.lastAlertPos.y);
          this.renderer.clampCamera();
        }
      },
    });

    // Center camera & auto-select player's starting MCV!
    if (this.latestSnapshot) {
      const mcv = this.latestSnapshot.units.find(
        (u) => u.ownerId === this.localPlayerId && UNITS[u.defId]?.abilities.includes('deploy_mcv')
      );
      const anchor = mcv ?? this.latestSnapshot.units.find((u) => u.ownerId === this.localPlayerId);
      if (anchor) {
        this.renderer.centerOnTile(anchor.x, anchor.y);
        this.renderer.clampCamera();
        if (mcv) this.input.selectedUnitIds.add(mcv.id);
      }
    }

    // Wire sidebar buttons
    document.querySelectorAll<HTMLButtonElement>('.sb-tab').forEach((btn) => {
      btn.onclick = () => {
        this.audio.playSfx('click');
        this.activeTab = btn.dataset.tab as BuildTab;
        this.refreshSidebarUI();
      };
    });
    document.getElementById('tool-repair')!.onclick = () => this.input?.setToolMode('repair');
    document.getElementById('tool-sell')!.onclick = () => this.input?.setToolMode('sell');
    document.getElementById('tool-attack')!.onclick = () => this.input?.setToolMode('attack_move');
    document.getElementById('tool-deploy')!.onclick = () => {
      if (!this.input) return;
      if (this.input.selectedUnitIds.size > 0) {
        this.dispatchCommand({ type: 'deploy', unitIds: Array.from(this.input.selectedUnitIds) });
      } else if (this.input.selectedBuildingId !== null) {
        const b = this.latestSnapshot?.buildings.find((x) => x.id === this.input!.selectedBuildingId);
        if (b && BUILDINGS[b.defId]?.isConYard) this.dispatchCommand({ type: 'pack_mcv', buildingId: b.id });
        else if (b && b.garrisonedIds.length > 0) this.dispatchCommand({ type: 'evacuate', entityId: b.id });
      }
    };
    document.getElementById('btn-bgm')!.onclick = () => {
      const on = this.audio.toggleBgm();
      document.getElementById('btn-bgm')!.textContent = on ? '🎵 音乐开' : '🎵 音乐关';
    };
    document.getElementById('btn-voice')!.onclick = () => {
      this.audio.voiceEnabled = !this.audio.voiceEnabled;
      document.getElementById('btn-voice')!.textContent = this.audio.voiceEnabled ? '🔊 语音开' : '🔇 静音';
    };
    document.getElementById('btn-exit-game')!.onclick = () => {
      this.teardownGameLoop();
      if (this.isMultiplayerGame) {
        this.net.leaveRoom();
        this.currentRoom = null;
      }
      this.screen = 'menu';
      this.renderScreen();
    };

    const chatInp = document.getElementById('hud-chat-input') as HTMLInputElement;
    chatInp.onkeydown = (e) => {
      if (e.key === 'Escape') {
        document.getElementById('hud-chat-wrap')!.style.display = 'none';
        chatInp.blur();
      } else if (e.key === 'Enter') {
        const text = chatInp.value.trim();
        chatInp.value = '';
        document.getElementById('hud-chat-wrap')!.style.display = 'none';
        chatInp.blur();
        if (text) {
          if (this.isMultiplayerGame) {
            this.dispatchCommand({ type: 'chat', text });
          } else {
            const p = this.latestSnapshot?.players[this.localPlayerId];
            this.chatLog.push({ sender: p?.name ?? '你', color: p?.color ?? '#ffd54f', text });
            this.updateChatOverlay();
          }
        }
      }
    };

    this.refreshSidebarUI();
    this.startGameLoop();
  }

  private openChatInput(): void {
    const wrap = document.getElementById('hud-chat-wrap');
    const inp = document.getElementById('hud-chat-input') as HTMLInputElement | null;
    if (wrap && inp) {
      wrap.style.display = 'flex';
      inp.focus();
    }
  }

  private dispatchCommand(cmd: PlayerCommand): void {
    if (this.isMultiplayerGame) {
      this.net.sendCommand(cmd);
    } else if (this.localEngine) {
      this.localEngine.executeCommand(this.localPlayerId, cmd);
    }
  }

  private checkPlacementValid(defId: string, tx: number, ty: number): boolean {
    if (this.localEngine) {
      return this.localEngine.canPlaceBuilding(this.localPlayerId, defId, tx, ty);
    }
    // Client-side preview validation for LAN multiplayer!
    const def = BUILDINGS[defId];
    const snap = this.latestSnapshot;
    const map = this.renderer?.mapDef;
    if (!def || !snap || !map) return false;
    if (tx < 0 || ty < 0 || tx + def.width > map.width || ty + def.height > map.height) return false;
    for (let dy = 0; dy < def.height; dy++) {
      for (let dx = 0; dx < def.width; dx++) {
        const t = this.clientTiles[(ty + dy) * map.width + (tx + dx)];
        const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
        if (def.waterOnly ? !isWater : isWater || t.terrain === 'cliff' || t.terrain === 'bridge') return false;
      }
    }
    // Check overlap with buildings in snapshot
    for (const b of snap.buildings) {
      if (tx < b.tileX + b.width && tx + def.width > b.tileX && ty < b.tileY + b.height && ty + def.height > b.tileY) {
        return false;
      }
    }
    const cx = tx + def.width / 2;
    const cy = ty + def.height / 2;
    const maxR = def.waterOnly ? 16 : 8.5;
    return snap.buildings.some(
      (b) =>
        b.ownerId === this.localPlayerId &&
        !BUILDINGS[b.defId]?.isWall &&
        Math.hypot(b.x - cx, b.y - cy) <= maxR + Math.max(b.width, b.height) * 0.5
    );
  }

  private applyNetworkSnapshot(snap: StateSnapshot): void {
    this.latestSnapshot = snap;
    this.applyOreDeltas(snap.oreDeltas);
    this.decodeFogFromSnapshot(snap);
    this.processSnapshotAudioAndAlerts(snap);
  }

  private applyOreDeltas(deltas: StateSnapshot['oreDeltas']): void {
    if (!deltas || deltas.length === 0) return;
    for (const d of deltas) {
      const tile = this.clientTiles[d.idx];
      if (!tile) continue;
      tile.ore = d.ore;
      tile.isGem = d.isGem;
      if (d.bridgeIntact !== undefined) tile.bridgeIntact = d.bridgeIntact;
      if (d.scorch !== undefined) tile.scorch = d.scorch;
    }
    this.minimap?.markTerrainDirty();
    this.renderer?.markTilesDirty();
  }

  private decodeFogFromSnapshot(snap: StateSnapshot): void {
    if (!this.renderer || !snap.fogBits) return;
    const len = this.clientTiles.length;
    if (!this.renderer.fogExplored || this.renderer.fogExplored.length !== len) {
      this.renderer.fogExplored = new Uint8Array(len);
      this.renderer.fogVisible = new Uint8Array(len);
    }
    const bin = atob(snap.fogBits);
    const exp = this.renderer.fogExplored;
    const vis = this.renderer.fogVisible!;
    for (let i = 0; i < len; i++) {
      const byte = bin.charCodeAt(i >> 2) || 0;
      const val = (byte >> ((i & 3) * 2)) & 3;
      exp[i] = val >= 1 ? 1 : 0;
      vis[i] = val >= 2 ? 1 : 0;
    }
  }

  private startGameLoop(): void {
    this.lastFrameTs = performance.now();
    this.simAccumulator = 0;

    const frame = (ts: number) => {
      const dt = Math.min(0.05, (ts - this.lastFrameTs) / 1000);
      this.lastFrameTs = ts;

      // Singleplayer deterministic tick loop
      if (!this.isMultiplayerGame && this.localEngine) {
        this.simAccumulator += dt;
        let steps = 0;
        while (this.simAccumulator >= SIM_DT && steps < 4) {
          this.localEngine.step();
          this.simAccumulator -= SIM_DT;
          steps++;
        }
        const fog = this.localEngine.getFogArrays(this.localPlayerId);
        if (fog && this.renderer) {
          this.renderer.fogExplored = fog.explored;
          this.renderer.fogVisible = fog.visible;
        }
        this.latestSnapshot = this.localEngine.createSnapshot(this.localPlayerId, false);
        this.localEngine.clearDirtyTiles();
        this.processSnapshotAudioAndAlerts(this.latestSnapshot);
      }

      // Camera smooth pan
      this.input?.updateCamera(dt);

      // Render HD Viewport + Radar Minimap
      if (this.latestSnapshot && this.renderer && this.minimap && this.input && this.activeConfig) {
        this.renderer.render(
          this.latestSnapshot,
          this.localPlayerId,
          this.input.selectedUnitIds,
          this.input.selectedBuildingId,
          this.activeConfig.fogOfWar,
          dt
        );
        this.minimap.render(
          this.latestSnapshot,
          this.localPlayerId,
          this.renderer,
          this.clientTiles,
          this.activeConfig.fogOfWar
        );

        // Throttled HUD DOM sync (~8 Hz)
        if (ts - this.lastUiSyncTs > 125) {
          this.lastUiSyncTs = ts;
          this.refreshSidebarUI();
        }

        // Show victory/defeat overlay once
        if (this.latestSnapshot.winnerTeamOrPlayer && !this.victoryShown) {
          this.victoryShown = true;
          this.showVictoryModal(this.latestSnapshot);
        }
      }

      this.rafId = requestAnimationFrame(frame);
    };

    this.rafId = requestAnimationFrame(frame);
  }

  private teardownGameLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input?.destroy();
    this.input = null;
    this.renderer?.dispose();
    this.renderer = null;
    this.minimap = null;
  }

  private processSnapshotAudioAndAlerts(snap: StateSnapshot): void {
    for (const a of snap.alerts) {
      if (this.processedAlertIds.has(a.id)) continue;
      this.processedAlertIds.add(a.id);
      if (a.playerId !== 'all' && a.playerId !== this.localPlayerId) continue;
      if (a.x !== undefined && a.y !== undefined) {
        this.lastAlertPos = { x: a.x, y: a.y };
      }
      if (a.severity === 'danger') this.audio.playSfx('alert');
      if (a.voiceKey) this.audio.speakEva(a.voiceKey);
    }

    for (const fx of snap.effects) {
      if (this.processedEffectIds.has(fx.id)) continue;
      this.processedEffectIds.add(fx.id);
      if (fx.kind === 'nuke_blast') {
        this.audio.playSfx('nuke');
        this.renderer?.triggerShake(18, 1.0);
      } else if (fx.kind === 'lightning_bolt') {
        this.audio.playSfx('lightning');
        this.renderer?.triggerShake(7, 0.35);
      } else if (fx.kind === 'prism_beam') {
        this.audio.playSfx('prism');
      } else if (fx.kind === 'tesla_arc') {
        this.audio.playSfx('tesla');
      } else if (fx.kind === 'explosion_large' || fx.kind === 'c4_blast') {
        this.audio.playSfx('explosion');
        this.renderer?.triggerShake(6, 0.3);
      } else if (fx.kind === 'chrono_warp') {
        this.audio.playSfx('chrono');
      }
    }
  }

  private refreshSidebarUI(): void {
    const snap = this.latestSnapshot;
    const cfg = this.activeConfig;
    if (!snap || !cfg) return;
    const me = snap.players[this.localPlayerId];
    if (!me) return;

    // Clock
    const mins = Math.floor(snap.timeSec / 60).toString().padStart(2, '0');
    const secs = Math.floor(snap.timeSec % 60).toString().padStart(2, '0');
    const clk = document.getElementById('hud-clock');
    if (clk) clk.textContent = `${mins}:${secs}`;

    // Credits & Power
    const credEl = document.getElementById('sb-credits');
    if (credEl) credEl.textContent = `$${Math.floor(me.credits).toLocaleString()}`;
    const pwrLabel = document.getElementById('sb-power-label');
    const pwrFill = document.getElementById('sb-power-fill');
    if (pwrLabel && pwrFill) {
      pwrLabel.textContent = `⚡ ${me.powerProduced}/${me.powerConsumed}`;
      pwrLabel.style.color = me.lowPower ? '#ff5252' : '#69f0ae';
      const ratio = me.powerProduced <= 0 ? 0 : Math.min(1, me.powerProduced / Math.max(1, me.powerConsumed * 1.25));
      pwrFill.style.width = `${Math.round(ratio * 100)}%`;
      pwrFill.style.background = me.lowPower ? '#ff1744' : me.powerProduced - me.powerConsumed < 60 ? '#ffca28' : '#69f0ae';
    }

    // Active tools highlight
    document.getElementById('tool-repair')?.classList.toggle('active', this.input?.cursorMode === 'repair');
    document.getElementById('tool-sell')?.classList.toggle('active', this.input?.cursorMode === 'sell');
    document.getElementById('tool-attack')?.classList.toggle('active', this.input?.cursorMode === 'attack_move');

    // Tabs active + ready dot
    document.querySelectorAll<HTMLButtonElement>('.sb-tab').forEach((btn) => {
      const tab = btn.dataset.tab as BuildTab;
      btn.classList.toggle('active', tab === this.activeTab);
      const q = me.queues[tab];
      const existingDot = btn.querySelector('.sb-tab-dot');
      if (q?.ready && !existingDot) {
        const dot = document.createElement('span');
        dot.className = 'sb-tab-dot';
        btn.appendChild(dot);
      } else if (!q?.ready && existingDot) {
        existingDot.remove();
      }
    });

    // Owned camps & buildings
    const myBuildings = snap.buildings.filter((b) => b.ownerId === me.id);
    const ownedDefs = new Set(myBuildings.map((b) => b.defId));
    const ownedCamps = new Set<CampId>([me.camp]);
    if (ownedDefs.has('conyard_china')) ownedCamps.add('china');
    if (ownedDefs.has('conyard_allied')) ownedCamps.add('allies');
    if (ownedDefs.has('conyard_soviet')) ownedCamps.add('soviets');

    // Build grid cameos
    const grid = document.getElementById('sb-build-grid');
    if (grid) {
      const items =
        this.activeTab === 'structures' || this.activeTab === 'defenses'
          ? Object.values(BUILDINGS).filter(
              (b) =>
                b.tab === this.activeTab &&
                canFactionBuildDef(b, ownedCamps, me.country, cfg.superweapons, cfg.mode) &&
                hasPrerequisites(b.prerequisites, ownedDefs, ownedCamps, true)
            )
          : Object.values(UNITS).filter(
              (u) =>
                u.tab === this.activeTab &&
                canFactionBuildDef(u, ownedCamps, me.country, cfg.superweapons, cfg.mode) &&
                hasPrerequisites(u.prerequisites, ownedDefs, ownedCamps, false)
            );

      const q = me.queues[this.activeTab];
      const backlogKey =
        this.activeTab === 'infantry' || this.activeTab === 'vehicles'
          ? me.unitQueueBacklog[this.activeTab].join(',')
          : '';
      const gridKey = `${this.activeTab}|${items.map((x) => x.id).join(',')}|${q?.defId ?? ''}:${Math.round((q?.progress ?? 0) * 100)}:${q?.ready ? 1 : 0}:${q?.paused ? 1 : 0}|${backlogKey}`;
      if (gridKey !== this.lastBuildGridKey) {
        this.lastBuildGridKey = gridKey;
        if (items.length === 0) {
          grid.innerHTML = `<div style="grid-column:1/-1; padding:14px 6px; font-size:12px; color:var(--ra-muted); text-align:center;">
            ${this.activeTab === 'structures' ? '请先选中基地车按 D 展开建造厂！' : this.activeTab === 'infantry' ? '请先建造「兵营」' : this.activeTab === 'vehicles' ? '请先建造「战车工厂 / 船坞 / 空指部」' : '请先建造兵营或雷达解锁防御建筑'}
          </div>`;
        } else {
          grid.innerHTML = items
            .map((item) => {
              const isCur = q?.defId === item.id;
              const isReady = Boolean(isCur && q?.ready);
              const prog = isCur ? Math.round((q?.progress ?? 0) * 100) : 0;
              const queuedCount =
                (isCur ? 1 : 0) +
                (this.activeTab === 'infantry' || this.activeTab === 'vehicles'
                  ? me.unitQueueBacklog[this.activeTab].filter((id) => id === item.id).length
                  : 0);
              const badgeText = isReady ? '就绪!' : q?.paused && isCur ? '暂停' : queuedCount > 0 ? (isCur ? `${prog}%${queuedCount > 1 ? ` ×${queuedCount}` : ''}` : `×${queuedCount}`) : '';
              const cameoImg = cameoGenerator.getCameo(item.id, me.color, me.camp);
              return `
                <div class="sb-cameo ${isReady ? 'ready' : isCur ? 'building' : ''}" data-def="${item.id}">
                  ${cameoImg ? `<img class="sb-cameo-img" src="${cameoImg}" alt="${item.name}" />` : ''}
                  <div class="sb-cameo-overlay">
                    <span class="sb-cameo-name">${item.name}</span>
                    <span class="sb-cameo-cost">$${item.cost}</span>
                  </div>
                  ${badgeText ? `<span class="sb-cameo-badge">${badgeText}</span>` : ''}
                  ${isCur ? `<div class="sb-cameo-progress" style="width:${prog}%;"></div>` : ''}
                </div>
              `;
            })
            .join('');

          grid.querySelectorAll<HTMLElement>('.sb-cameo').forEach((card) => {
            const defId = card.dataset.def!;
            card.onmouseenter = () => {
              this.hoveredDefId = defId;
              const d = BUILDINGS[defId] ?? UNITS[defId];
              const tip = document.getElementById('sb-tooltip');
              if (tip && d) tip.innerHTML = `<strong style="color:var(--ra-gold);">${d.name} ($${d.cost})</strong> — ${d.description}`;
            };
            card.onclick = (e) => {
              this.audio.unlock();
              this.audio.playSfx('click');
              const curQ = me.queues[this.activeTab];
              if (curQ && curQ.defId === defId && curQ.ready) {
                this.input?.startBuildingPlacement(defId);
              } else {
                this.dispatchCommand({ type: 'queue_start', defId, count: e.shiftKey ? 5 : 1 });
              }
            };
            card.oncontextmenu = (e) => {
              e.preventDefault();
              this.audio.playSfx('click');
              const curQ = me.queues[this.activeTab];
              if (curQ && curQ.defId === defId) {
                if (!curQ.paused && !curQ.ready) {
                  this.dispatchCommand({ type: 'queue_pause', tab: this.activeTab });
                } else {
                  this.dispatchCommand({ type: 'queue_cancel', tab: this.activeTab, cancelAll: e.shiftKey });
                }
              }
            };
          });
        }
      }
    }

    // Superweapons top-left panel (All players' nuke/weather timers + your ready buttons!)
    const swPanel = document.getElementById('hud-sw-panel');
    if (swPanel) {
      const swNames: Record<SuperweaponType, string> = {
        nuke: '☢ 核导弹',
        lightning: '⚡ 闪电风暴',
        iron_curtain: '🛡 铁幕装置',
        chronosphere: '🌀 超时空传送',
        paratroopers: '🪂 空降伞兵',
        spy_satellite: '🛰 间谍卫星',
      };
      const rows: string[] = [];
      for (const p of Object.values(snap.players)) {
        if (p.defeated) continue;
        for (const sw of p.superweapons) {
          const isMine = p.id === me.id;
          if (!isMine && sw.type !== 'nuke' && sw.type !== 'lightning') continue;
          const mm = Math.floor(sw.remaining / 60).toString().padStart(2, '0');
          const ss = Math.floor(sw.remaining % 60).toString().padStart(2, '0');
          if (isMine && sw.ready) {
            rows.push(`<button class="sw-btn fire-sw-btn" data-sw="${sw.type}">${swNames[sw.type]} — 已就绪！点击发射</button>`);
          } else {
            rows.push(
              `<div class="hud-pill" style="border-left-color:${p.color};">${isMine ? '我方' : p.name} ${swNames[sw.type]}：<strong style="font-family:monospace; color:${sw.ready ? '#ff5252' : '#ffd54f'};">${sw.ready ? '已就绪!' : `${mm}:${ss}`}</strong></div>`
            );
          }
        }
      }
      swPanel.innerHTML = rows.join('');
      swPanel.querySelectorAll<HTMLButtonElement>('.fire-sw-btn').forEach((btn) => {
        btn.onclick = () => {
          this.audio.playSfx('select');
          this.input?.startSuperweaponAim(btn.dataset.sw as SuperweaponType);
        };
      });
    }

    // Campaign objectives
    const campPanel = document.getElementById('hud-campaign-panel');
    if (campPanel && snap.campaignObjectives) {
      campPanel.innerHTML = `<div class="hud-pill" style="flex-direction:column; align-items:flex-start; gap:3px;">
        <strong style="color:var(--ra-gold);">战役目标：</strong>
        ${snap.campaignObjectives.map((o) => `<span style="color:${o.completed ? '#69f0ae' : '#eceff4'};">${o.completed ? '✔' : '☐'} ${o.text}</span>`).join('')}
      </div>`;
    }

    // Selection inspector (prune dead/deployed unit IDs automatically!)
    const selBox = document.getElementById('hud-selection');
    if (selBox && this.input) {
      if (this.input.selectedUnitIds.size > 0) {
        const aliveIds = new Set(snap.units.map((u) => u.id));
        for (const id of Array.from(this.input.selectedUnitIds)) {
          if (!aliveIds.has(id)) this.input.selectedUnitIds.delete(id);
        }
      }
      if (this.input.selectedBuildingId !== null && !snap.buildings.some((b) => b.id === this.input!.selectedBuildingId)) {
        this.input.selectedBuildingId = null;
      }

      if (this.input.cursorMode === 'place' && this.input.placingDefId) {
        selBox.innerHTML = `<strong style="color:#69f0ae;">📐 建造放置模式：${BUILDINGS[this.input.placingDefId]?.name}</strong> — 绿色区域左键放下，右键/Esc 取消`;
      } else if (this.input.cursorMode === 'superweapon' && this.input.aimingSw) {
        const msg =
          this.input.aimingSw.type === 'chronosphere'
            ? this.input.aimingSw.stage === 1
              ? '第 1 步：点击要传送的战车区域'
              : '第 2 步：点击传送目标落点！'
            : '点击地图任意位置释放超级武器！(右键取消)';
        selBox.innerHTML = `<strong style="color:#ff5252;">🎯 超级武器瞄准中</strong> — ${msg}`;
      } else if (this.input.selectedUnitIds.size > 0) {
        const selUnits = snap.units.filter((u) => this.input!.selectedUnitIds.has(u.id));
        if (selUnits.length === 1) {
          const u = selUnits[0];
          const d = UNITS[u.defId];
          const hint = d?.abilities.includes('deploy_mcv')
            ? '按 <kbd>D</kbd> 或双击展开建造厂！'
            : d?.abilities.includes('deploy_sandbag')
            ? '按 <kbd>D</kbd> 部署/收起沙袋重火力阵地！'
            : d?.abilities.includes('deploy_rad')
            ? '按 <kbd>D</kbd> 释放辐射污染场！'
            : d?.abilities.includes('engineer')
            ? '右键敌方/中立建筑占领，右键己方建筑满血修复！'
            : d?.abilities.includes('spy')
            ? '右键敌方矿厂/电厂/兵营/超武潜入破坏！'
            : d?.description ?? '';
          selBox.innerHTML = `<strong style="color:var(--ra-gold);">${d?.name}</strong> (HP ${Math.round(u.hp)}/${u.maxHp}${u.veterancy > 0 ? (u.veterancy === 2 ? ' ★★★' : ' ★') : ''}) — ${hint}`;
        } else {
          selBox.innerHTML = `<strong style="color:var(--ra-gold);">已选中 ${selUnits.length} 个作战单位</strong> — 右键移动/集火 · <kbd>A</kbd> 攻击移动 · <kbd>D</kbd> 部署 · <kbd>X</kbd> 散开 · <kbd>Ctrl+1~9</kbd> 编队`;
        }
      } else if (this.input.selectedBuildingId !== null) {
        const b = snap.buildings.find((x) => x.id === this.input!.selectedBuildingId);
        if (b) {
          const d = BUILDINGS[b.defId];
          const extra = d?.isConYard
            ? '按 <kbd>D</kbd> 可收起为基地车转移'
            : d?.garrisonCapacity
            ? `已驻军 ${b.garrisonedIds.length}/${d.garrisonCapacity}，按 <kbd>D</kbd> 全体撤出`
            : '右键地图可设定出兵集结点';
          selBox.innerHTML = `<strong style="color:var(--ra-gold);">${d?.name}</strong> (HP ${Math.round(b.hp)}/${b.maxHp}) — ${extra}`;
        }
      } else {
        selBox.innerHTML = `<strong style="color:var(--ra-gold);">战术指挥就绪</strong> — 左键框选单位 · 右键移动/攻击/驻军 · <kbd>Q/W/E/R</kbd> 切换建造栏 · <kbd>H</kbd> 回基地`;
      }
    }

    // Recent alerts
    const alertsEl = document.getElementById('hud-alerts');
    if (alertsEl) {
      const mine = snap.alerts.filter((a) => a.playerId === 'all' || a.playerId === me.id).slice(-4);
      alertsEl.innerHTML = mine
        .map((a) => `<div class="hud-alert-item ${a.severity}" data-x="${a.x ?? ''}" data-y="${a.y ?? ''}">${escapeHtml(a.text)}</div>`)
        .join('');
      alertsEl.querySelectorAll<HTMLElement>('.hud-alert-item').forEach((el) => {
        el.onclick = () => {
          const ax = Number(el.dataset.x);
          const ay = Number(el.dataset.y);
          if (!Number.isNaN(ax) && !Number.isNaN(ay) && el.dataset.x !== '' && this.renderer) {
            this.renderer.centerOnTile(ax, ay);
            this.renderer.clampCamera();
          }
        };
      });
    }
  }

  private updateChatOverlay(): void {
    const el = document.getElementById('hud-chat-log');
    if (!el) return;
    el.innerHTML = this.chatLog
      .slice(-5)
      .map((c) => `<div style="background:rgba(0,0,0,0.65); padding:3px 8px; border-radius:3px;"><strong style="color:${c.color};">${escapeHtml(c.sender)}:</strong> ${escapeHtml(c.text)}</div>`)
      .join('');
  }

  private showVictoryModal(snap: StateSnapshot): void {
    const me = snap.players[this.localPlayerId];
    const won =
      snap.winnerTeamOrPlayer === this.localPlayerId ||
      (me && me.team > 0 && snap.winnerTeamOrPlayer === `TEAM_${me.team}`);

    const rows = Object.values(snap.players)
      .map(
        (p) => `
        <tr>
          <td><span style="color:${p.color}; font-weight:800;">●</span> ${escapeHtml(p.name)} (${COUNTRIES[p.country].name})</td>
          <td>${p.defeated ? '<span style="color:#ff5252;">战败</span>' : '<span style="color:#69f0ae;">胜利</span>'}</td>
          <td>${p.kills}</td>
          <td>${p.losses}</td>
          <td>${p.buildingsBuilt} / ${p.buildingsLost}</td>
          <td>$${Math.round(p.oreHarvested).toLocaleString()}</td>
        </tr>
      `
      )
      .join('');

    const modal = document.createElement('div');
    modal.className = 'ra-modal-backdrop';
    modal.innerHTML = `
      <div class="ra-modal">
        <h2 style="margin:0 0 6px; text-align:center; font-size:28px; color:${won ? '#ffd54f' : '#ff5252'};">
          ${won ? '★ 战役胜利 — MISSION ACCOMPLISHED ★' : '✖ 任务失败 — MISSION FAILED ✖'}
        </h2>
        <div style="text-align:center; color:var(--ra-muted); font-size:13px;">
          总战斗时长：${Math.floor(snap.timeSec / 60)} 分 ${Math.floor(snap.timeSec % 60)} 秒
        </div>
        <table class="ra-table">
          <thead>
            <tr><th>指挥官</th><th>结果</th><th>击杀</th><th>战损</th><th>建造/损毁</th><th>总采矿收入</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div style="display:flex; justify-content:center; gap:12px; margin-top:20px;">
          <button class="ra-btn ra-btn-primary" id="modal-return-btn">返回主菜单</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#modal-return-btn')!.addEventListener('click', () => {
      modal.remove();
      this.teardownGameLoop();
      if (this.isMultiplayerGame) {
        this.net.leaveRoom();
        this.currentRoom = null;
      }
      this.screen = 'menu';
      this.renderScreen();
    });
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
