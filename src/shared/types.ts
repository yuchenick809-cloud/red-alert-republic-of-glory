// ============================================================
// 《红色警戒2：共和国之辉 HD》 Core Shared Type Definitions
// ============================================================

export type CampId = 'china' | 'allies' | 'soviets';

export type CountryId =
  | 'china'
  | 'usa'
  | 'korea'
  | 'france'
  | 'germany'
  | 'britain'
  | 'russia'
  | 'iraq'
  | 'libya'
  | 'cuba';

export type GameModeId =
  | 'battle'         // 常规作战
  | 'ffa'            // 自由交战
  | 'naval'          // 海战模式
  | 'meatgrinder'    // 肉搏战 (步兵/基地战)
  | 'superweapon'    // 超级武器竞赛
  | 'unholy'         // 生死斗 (开局送三阵营基地车!)
  | 'campaign';      // 经典战役

export type AIDifficulty = 'easy' | 'medium' | 'brutal';

export type TerrainType =
  | 'grass'
  | 'snow'
  | 'sand'
  | 'urban'
  | 'road'
  | 'water'
  | 'deep_water'
  | 'cliff'
  | 'bridge'
  | 'shore';

export type ArmorType =
  | 'none'      // Infantry
  | 'flak'      // Deployed / armored infantry
  | 'light'     // Light vehicles / aircraft
  | 'medium'    // Main battle tanks
  | 'heavy'     // Apocalypse / Kirov / Heavy ships
  | 'wood'      // Light structures
  | 'steel'     // Main structures / defenses
  | 'concrete'; // Walls / Superweapons / ConYard

export type WarheadType =
  | 'sa'        // Small arms (anti-infantry)
  | 'he'        // High explosive (vs buildings/infantry)
  | 'ap'        // Armor piercing (vs tanks)
  | 'prism'     // Refracting prism laser
  | 'tesla'     // Electric arc
  | 'aa'        // Anti-air flak / missile
  | 'c4'        // Instant building demolition
  | 'nuke'      // Nuclear warhead
  | 'rad'       // Radiation
  | 'chrono'    // Chrono erase
  | 'sonic'     // Dolphin sonic wave
  | 'dog'       // Instant vs infantry & spies
  | 'sniper'    // Instant vs infantry
  | 'repair';   // Repair beam

export type MovementDomain = 'land' | 'water' | 'amphibious' | 'air';

export type BuildTab = 'structures' | 'defenses' | 'infantry' | 'vehicles';

export type SuperweaponType =
  | 'nuke'
  | 'lightning'
  | 'iron_curtain'
  | 'chronosphere'
  | 'paratroopers'
  | 'spy_satellite';

export type UnitAbility =
  | 'deploy_sandbag'    // PLA Soldier / GI deploys into fortified bunker
  | 'deploy_mcv'        // MCV deploys into Construction Yard
  | 'deploy_rad'        // Desolator deploys radiation field
  | 'harvester'         // Collects ore/gems
  | 'chrono_harvester'  // Teleports back to refinery
  | 'engineer'          // Captures enemy buildings, repairs friendly
  | 'spy'               // Disguises & infiltrates buildings
  | 'detect_spy'        // Attack dog detects disguised spies
  | 'c4_building'       // Tanya / SEAL one-shots buildings
  | 'mind_control'      // Yuri mind-controls enemy units
  | 'crazy_ivan'        // Plants timed C4 bomb on units/buildings
  | 'mirage_disguise'   // Mirage tank disguises as a tree when idle
  | 'prism_refract'     // Prism tank splits beam onto nearby enemies
  | 'terror_drone'      // Leaps into enemy tank and damages over time
  | 'ifv_morph'         // IFV changes weapon based on garrisoned infantry
  | 'transport'         // Carries infantry/units
  | 'carrier_drones'    // Aircraft carrier / Dreadnought launches strike craft/missiles
  | 'suicide_nuke'      // Demolition Truck / Terrorist explodes on impact/death
  | 'tesla_boost'       // Tesla Trooper boosts nearby Tesla Coils
  | 'anti_crush'        // Cannot be crushed by tanks
  | 'crusher'           // Crushes enemy infantry
  | 'submerged'         // Typhoon Sub stealth underwater
  | 'squid_grab'        // Giant Squid latches onto enemy ships
  | 'chrono_move'       // Chrono Legionnaire teleports instead of walking
  | 'garrison_capable'; // Can garrison neutral civilian buildings

export interface WeaponDef {
  damage: number;
  warhead: WarheadType;
  range: number;          // In tiles
  cooldown: number;       // In seconds
  splash?: number;        // Splash radius in tiles
  projectileSpeed?: number; // Tiles/sec; 0 or undefined = instant hitscan/beam
  projectileType: 'bullet' | 'shell' | 'rocket' | 'laser' | 'prism' | 'tesla' | 'flak' | 'bomb' | 'torpedo' | 'sonic' | 'chrono' | 'rad' | 'melee' | 'v3' | 'repair';
  canTargetGround: boolean;
  canTargetAir: boolean;
  canTargetWater?: boolean;
  burst?: number;
  minRange?: number;
  refractCount?: number;  // Prism split count
}

export interface BuildingDef {
  id: string;
  name: string;
  nameEn: string;
  camps: CampId[];
  countries?: CountryId[]; // If restricted to specific countries
  tab: 'structures' | 'defenses';
  cost: number;
  buildTime: number;       // Base seconds
  maxHp: number;
  armor: ArmorType;
  power: number;           // Positive = generates, Negative = consumes
  width: number;           // Tiles in X
  height: number;          // Tiles in Y
  sight: number;           // Shroud reveal radius in tiles
  prerequisites: string[]; // Required building IDs (OR groups handled in logic)
  weapon?: WeaponDef;
  isConYard?: boolean;
  isRefinery?: boolean;
  isBarracks?: boolean;
  isWarFactory?: boolean;
  isShipyard?: boolean;
  isAirpad?: boolean;
  isRadar?: boolean;
  isServiceDepot?: boolean;
  isBattleLab?: boolean;
  isCloningVat?: boolean;
  isOrePurifier?: boolean;
  isIndustrialPlant?: boolean;
  isGapGenerator?: boolean;
  isSpySatellite?: boolean;
  isPrismTower?: boolean;
  isTeslaCoil?: boolean;
  isWall?: boolean;
  isTechNeutral?: boolean; // Oil derrick, hospital, airport, civilian building
  techType?: 'oil_derrick' | 'hospital' | 'airport' | 'civilian' | 'ore_drill';
  garrisonCapacity?: number;
  waterOnly?: boolean;
  superweapon?: SuperweaponType;
  superweaponCooldown?: number; // Seconds
  nukeOnDeath?: boolean;   // Soviet Nuclear Reactor explodes!
  incomePerTick?: number;  // Oil derrick passive income
  description: string;
  visualStyle: string;     // Renderer template key
  iconColor: string;
}

export interface UnitDef {
  id: string;
  name: string;
  nameEn: string;
  camps: CampId[];
  countries?: CountryId[];
  tab: 'infantry' | 'vehicles';
  category: 'infantry' | 'vehicle' | 'aircraft' | 'naval';
  cost: number;
  buildTime: number;
  maxHp: number;
  armor: ArmorType;
  speed: number;           // Tiles per second
  sight: number;
  domain: MovementDomain;
  prerequisites: string[];
  weapon?: WeaponDef;
  deployedWeapon?: WeaponDef; // For PLA Soldier / GI / Desolator
  antiAirWeapon?: WeaponDef;  // Secondary AA (Apocalypse Tank!)
  abilities: UnitAbility[];
  cargoCapacity?: number;
  harvestCapacity?: number;
  radius: number;          // Collision radius in tiles
  isNaval?: boolean;
  isAircraft?: boolean;
  description: string;
  visualStyle: string;
  iconColor: string;
}

export interface CountryDef {
  id: CountryId;
  camp: CampId;
  name: string;
  nameEn: string;
  flagColors: [string, string, string];
  emblem: string;
  specialUnitOrBuilding: string;
  bonusDesc: string;
}

export interface LobbyPlayerSlot {
  slotIndex: number;
  id: string;              // Player network ID or 'ai-N'
  name: string;
  isAI: boolean;
  aiDifficulty: AIDifficulty;
  country: CountryId;
  colorIndex: number;
  team: number;            // 0 = FFA / no team, 1..4 = Team A..D
  spawnIndex: number;      // -1 = random, 0..7 = fixed spot
  ready: boolean;
  isHost?: boolean;
  connected?: boolean;
  pingMs?: number;
}

export interface GameConfig {
  mode: GameModeId;
  mapId: string;
  startingCredits: number;
  unitCount: number;
  gameSpeed: number;       // 1..6 (3 = normal)
  shortGame: boolean;
  superweapons: boolean;
  mcvRepacks: boolean;
  crates: boolean;
  fogOfWar: boolean;
  buildOffAlly: boolean;
  campaignId?: string;
  seed: number;
  players: LobbyPlayerSlot[];
}

export interface MapDef {
  id: string;
  name: string;
  nameEn: string;
  theme: 'snow' | 'temperate' | 'desert' | 'urban' | 'island';
  width: number;
  height: number;
  maxPlayers: number;
  description: string;
  recommendedModes: GameModeId[];
  spawns: Array<{ x: number; y: number }>;
  previewAccent: string;
}

export interface CampaignObjective {
  id: string;
  text: string;
  completed: boolean;
  primary: boolean;
}

export interface CampaignMissionDef {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  mapId: string;
  playerCountry: CountryId;
  enemyCountry: CountryId;
  briefing: string;
  startingCredits: number;
  aiDifficulty: AIDifficulty;
  objectives: Array<{ id: string; text: string; primary: boolean }>;
  reinforcementTimeSec?: number;
}

// ============================================================
// Runtime Game State Entities
// ============================================================

export interface TileData {
  terrain: TerrainType;
  elevation: number;      // 0 = water, 1 = ground, 2 = high plateau
  ore: number;            // 0..100
  isGem: boolean;         // True = high-value purple/blue gem!
  buildingId: number | null;
  tree: boolean;
  bridgeHp?: number;
  bridgeIntact?: boolean;
  scorch?: number;        // 0..1 visual crater/scorch mark
}

export interface ProductionItem {
  defId: string;
  tab: BuildTab;
  progress: number;       // 0..1
  costPaid: number;
  totalCost: number;
  buildTime: number;
  paused: boolean;
  ready: boolean;         // For buildings waiting to be placed
  count: number;          // Queued count for units
}

export interface SuperweaponState {
  type: SuperweaponType;
  buildingId: number;
  cooldown: number;       // Total seconds
  remaining: number;      // Seconds left (0 = READY!)
  ready: boolean;
}

export interface PlayerState {
  id: string;
  slotIndex: number;
  name: string;
  camp: CampId;
  country: CountryId;
  color: string;
  colorIndex: number;
  team: number;
  isAI: boolean;
  aiDifficulty: AIDifficulty;
  credits: number;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  hasRadar: boolean;
  spySatelliteActive: boolean;
  defeated: boolean;
  defeatedReason?: string;
  kills: number;
  losses: number;
  buildingsBuilt: number;
  buildingsLost: number;
  oreHarvested: number;
  queues: Record<BuildTab, ProductionItem | null>;
  unitQueueBacklog: Record<'infantry' | 'vehicles', string[]>;
  primaryBuildings: Partial<Record<'barracks' | 'warFactory' | 'shipyard' | 'airpad', number>>;
  superweapons: SuperweaponState[];
  unlockedHiddenTech: boolean; // From Spy infiltrating enemy Battle Lab!
  powerOutageTimer: number;    // From Spy infiltrating Power Plant!
  shroudRevealed: boolean;
}

export interface EntityBase {
  id: number;
  defId: string;
  ownerId: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  veterancy: 0 | 1 | 2;  // 0=Rookie, 1=Veteran, 2=Elite (3-star!)
  xp: number;
  ironCurtainTimer: number;
  chronoFreezeTimer: number;
  ivanBombTimer: number;  // >0 means Crazy Ivan bomb ticking!
  terrorDroneInside: boolean;
  mindControlledBy: number | null; // Entity ID of Yuri controlling this unit
  originalOwnerId?: string;
  selected?: boolean;
}

export interface BuildingEntity extends EntityBase {
  kind: 'building';
  tileX: number;
  tileY: number;
  width: number;
  height: number;
  turretAngle: number;
  attackCooldown: number;
  repairing: boolean;
  rallyX?: number;
  rallyY?: number;
  garrisonedIds: string[]; // Unit defIds inside civilian building
  garrisonOwnerId?: string;
  poweredOff?: boolean;
  buildAnim: number;       // 0..1 unfold animation
  fireFlash: number;
}

export interface UnitEntity extends EntityBase {
  kind: 'unit';
  angle: number;
  turretAngle: number;
  vx: number;
  vy: number;
  targetX: number | null;
  targetY: number | null;
  path: Array<{ x: number; y: number }>;
  attackTargetId: number | null;
  forceAttackPos: { x: number; y: number } | null;
  attackMoveTarget: { x: number; y: number } | null;
  guardPos: { x: number; y: number } | null;
  attackCooldown: number;
  deployed: boolean;
  disguisedAs: string | null; // For Spy (enemy unit defId) or Mirage ('tree')
  harvestState?: 'idle' | 'seeking' | 'harvesting' | 'returning' | 'unloading';
  cargoOre: number;
  cargoGems: number;
  passengers: Array<{ defId: string; hp: number; maxHp: number; veterancy: 0 | 1 | 2 }>;
  mindControllingId: number | null;
  fireFlash: number;
  moveOrderStuckTicks: number;
  isAirborne: boolean;
  altitude: number;
  captureTargetId?: number | null;
  enterTargetId?: number | null;
  repairTargetId?: number | null;
  patrolState?: number;
}

export interface ProjectileEntity {
  id: number;
  ownerId: string;
  sourceId: number;
  type: WeaponDef['projectileType'];
  warhead: WarheadType;
  damage: number;
  splash: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  speed: number;
  progress: number;       // 0..1
  arcHeight: number;
  color: string;
  isElite?: boolean;
}

export interface CrateEntity {
  id: number;
  x: number;
  y: number;
  kind: 'money' | 'veterancy' | 'heal' | 'reveal' | 'unit' | 'speed' | 'armor' | 'nuke_trap';
  ttl: number;
}

export interface RadiationZone {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  maxTtl: number;
  dps: number;
}

export interface VisualEffect {
  id: number;
  kind:
    | 'explosion_small'
    | 'explosion_med'
    | 'explosion_large'
    | 'nuke_blast'
    | 'lightning_bolt'
    | 'lightning_storm'
    | 'prism_beam'
    | 'tesla_arc'
    | 'chrono_warp'
    | 'iron_curtain'
    | 'muzzle'
    | 'heal_spark'
    | 'text_popup'
    | 'radar_ping'
    | 'water_splash'
    | 'rad_pulse'
    | 'c4_blast'
    | 'mind_link';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius?: number;
  color?: string;
  text?: string;
  age: number;
  duration: number;
  power?: number;
}

export interface GameAlert {
  id: number;
  playerId: string | 'all';
  text: string;
  voiceKey?: string;
  x?: number;
  y?: number;
  severity: 'info' | 'warning' | 'danger' | 'success';
  tick: number;
}

// ============================================================
// Player Commands (Sent locally or over LAN WebSocket)
// ============================================================

export type PlayerCommand =
  | { type: 'move'; unitIds: number[]; x: number; y: number; forceMove?: boolean }
  | { type: 'attack_move'; unitIds: number[]; x: number; y: number }
  | { type: 'attack_target'; unitIds: number[]; targetId: number }
  | { type: 'force_attack'; unitIds: number[]; x: number; y: number }
  | { type: 'stop'; unitIds: number[] }
  | { type: 'guard'; unitIds: number[] }
  | { type: 'scatter'; unitIds: number[] }
  | { type: 'deploy'; unitIds: number[] }
  | { type: 'pack_mcv'; buildingId: number }
  | { type: 'enter_target'; unitIds: number[]; targetId: number }
  | { type: 'evacuate'; entityId: number }
  | { type: 'set_rally'; buildingId: number; x: number; y: number }
  | { type: 'set_primary'; buildingId: number }
  | { type: 'queue_start'; defId: string; count?: number }
  | { type: 'queue_cancel'; tab: BuildTab; cancelAll?: boolean }
  | { type: 'queue_pause'; tab: BuildTab }
  | { type: 'place_building'; defId: string; tileX: number; tileY: number }
  | { type: 'sell_building'; buildingId: number }
  | { type: 'toggle_repair'; buildingId: number }
  | { type: 'fire_superweapon'; swType: SuperweaponType; x: number; y: number; x2?: number; y2?: number }
  | { type: 'chat'; text: string; teamOnly?: boolean }
  | { type: 'surrender' };

// ============================================================
// LAN Networking Protocol
// ============================================================

export interface RoomSummary {
  roomId: string;
  name: string;
  hostName: string;
  mapId: string;
  mode: GameModeId;
  playerCount: number;
  maxPlayers: number;
  status: 'lobby' | 'playing' | 'finished';
}

export interface RoomState {
  roomId: string;
  name: string;
  hostId: string;
  status: 'lobby' | 'playing' | 'finished';
  config: GameConfig;
  chat: Array<{ sender: string; color: string; text: string; time: number }>;
  lanUrls: string[];
}

export interface StateSnapshot {
  tick: number;
  timeSec: number;
  paused: boolean;
  winnerTeamOrPlayer: string | null;
  players: Record<string, PlayerState>;
  buildings: BuildingEntity[];
  units: UnitEntity[];
  projectiles: ProjectileEntity[];
  crates: CrateEntity[];
  radiationZones: RadiationZone[];
  effects: VisualEffect[];
  alerts: GameAlert[];
  oreDeltas: Array<{ idx: number; ore: number; isGem: boolean; bridgeIntact?: boolean; scorch?: number }>;
  fogBits?: string; // Base64 compressed fog of war visibility per player
  campaignObjectives?: CampaignObjective[];
}

export type ClientToServerMsg =
  | { type: 'hello'; playerName: string }
  | { type: 'list_rooms' }
  | { type: 'create_room'; roomName: string; playerName: string }
  | { type: 'join_room'; roomId: string; playerName: string }
  | { type: 'leave_room' }
  | { type: 'update_slot'; slotIndex: number; patch: Partial<LobbyPlayerSlot> }
  | { type: 'add_ai' }
  | { type: 'remove_slot'; slotIndex: number }
  | { type: 'update_config'; patch: Partial<GameConfig> }
  | { type: 'toggle_ready' }
  | { type: 'lobby_chat'; text: string }
  | { type: 'start_game' }
  | { type: 'game_command'; command: PlayerCommand }
  | { type: 'ping'; ts: number };

export type ServerToClientMsg =
  | { type: 'welcome'; clientId: string; lanUrls: string[]; discoveredServers: Array<{ name: string; url: string; rooms: number }> }
  | { type: 'room_list'; rooms: RoomSummary[]; discoveredServers: Array<{ name: string; url: string; rooms: number }> }
  | { type: 'room_state'; room: RoomState; yourSlotIndex: number }
  | { type: 'game_started'; config: GameConfig; yourPlayerId: string; initialSnapshot: StateSnapshot; tilesBase64?: string }
  | { type: 'state_snapshot'; snapshot: StateSnapshot }
  | { type: 'chat_message'; sender: string; color: string; text: string; teamOnly?: boolean }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };
