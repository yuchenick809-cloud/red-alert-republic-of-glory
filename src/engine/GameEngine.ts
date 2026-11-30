import {
  BUILDINGS,
  UNITS,
  canFactionBuildDef,
  getMinerForCamp,
  getStartingConYardId,
  getStartingMcvId,
  hasPrerequisites,
} from '../shared/catalog';
import { CAMPAIGN_MISSIONS } from '../shared/campaigns';
import {
  BUILD_RADIUS_TILES,
  DAMAGE_MATRIX,
  FACTION_COLORS,
  GEM_VALUE_PER_UNIT,
  ORE_VALUE_PER_UNIT,
  REPAIR_COST_PER_HP,
  SELL_REFUND_RATIO,
  SIM_DT,
  VETERANCY_BONUSES,
} from '../shared/constants';
import { getCampOfCountry } from '../shared/factions';
import type {
  BuildTab,
  BuildingDef,
  BuildingEntity,
  CampId,
  CampaignObjective,
  CrateEntity,
  GameAlert,
  GameConfig,
  MapDef,
  PlayerCommand,
  PlayerState,
  ProjectileEntity,
  RadiationZone,
  StateSnapshot,
  SuperweaponType,
  TileData,
  UnitDef,
  UnitEntity,
  VisualEffect,
  WeaponDef,
} from '../shared/types';
import { AIController } from './AIController';
import { SeededRNG, generateMap } from './MapGenerator';
import { findPath, isTilePassable } from './Pathfinding';

interface ActiveLightningStorm {
  ownerId: string;
  x: number;
  y: number;
  remainingSec: number;
  nextStrikeSec: number;
}

interface IncomingNuke {
  ownerId: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  remainingSec: number;
  totalSec: number;
}

export class GameEngine {
  public config: GameConfig;
  public mapDef: MapDef;
  public mapWidth: number;
  public mapHeight: number;
  public tiles: TileData[];

  public tick = 0;
  public timeSec = 0;
  public paused = false;
  public winnerTeamOrPlayer: string | null = null;

  public players: Record<string, PlayerState> = {};
  public buildings: BuildingEntity[] = [];
  public units: UnitEntity[] = [];
  public projectiles: ProjectileEntity[] = [];
  public crates: CrateEntity[] = [];
  public radiationZones: RadiationZone[] = [];
  public effects: VisualEffect[] = [];
  public alerts: GameAlert[] = [];
  public campaignObjectives: CampaignObjective[] = [];

  private nextEntityId = 1;
  private nextEffectId = 1;
  private nextAlertId = 1;
  private rng: SeededRNG;
  private ai = new AIController();
  private activeStorms: ActiveLightningStorm[] = [];
  private incomingNukes: IncomingNuke[] = [];
  private dirtyTileIndices = new Set<number>();
  private fogExplored = new Map<string, Uint8Array>();
  private fogVisible = new Map<string, Uint8Array>();
  private campaignReinforcementDone = false;

  constructor(config: GameConfig) {
    this.config = config;
    this.rng = new SeededRNG(config.seed || 2026);
    const gen = generateMap(config.mapId, config.seed || 2026);
    this.mapDef = gen.def;
    this.mapWidth = gen.width;
    this.mapHeight = gen.height;
    this.tiles = gen.tiles;

    // Spawn neutral structures (Oil derricks, urban buildings, hospitals, ore drills)
    for (const ns of gen.neutralStructures) {
      const def = BUILDINGS[ns.defId];
      if (!def) continue;
      if (ns.tileX >= 0 && ns.tileY >= 0 && ns.tileX + def.width <= this.mapWidth && ns.tileY + def.height <= this.mapHeight) {
        this.spawnBuilding(ns.defId, 'neutral', ns.tileX, ns.tileY, true);
      }
    }

    // Initialize players & spawns
    this.initPlayers();

    // Initialize campaign objectives if campaign mode
    if (config.mode === 'campaign' && config.campaignId) {
      const mission = CAMPAIGN_MISSIONS.find((m) => m.id === config.campaignId);
      if (mission) {
        this.campaignObjectives = mission.objectives.map((o) => ({ ...o, completed: false }));
      }
    }

    // Initial fog pass
    this.updateFogOfWar();
  }

  private initPlayers(): void {
    const usedSpawns = new Set<number>();
    const availableSpawns = this.mapDef.spawns.map((_, i) => i);

    for (const slot of this.config.players) {
      const camp = getCampOfCountry(slot.country);
      const colorEntry = FACTION_COLORS[slot.colorIndex % FACTION_COLORS.length];

      const player: PlayerState = {
        id: slot.id,
        slotIndex: slot.slotIndex,
        name: slot.name,
        camp,
        country: slot.country,
        color: colorEntry.hex,
        colorIndex: slot.colorIndex,
        team: this.config.mode === 'ffa' ? 0 : slot.team,
        isAI: slot.isAI,
        aiDifficulty: slot.aiDifficulty,
        credits: this.config.mode === 'superweapon' ? Math.max(this.config.startingCredits, 30000) : this.config.startingCredits,
        powerProduced: 0,
        powerConsumed: 0,
        lowPower: false,
        hasRadar: false,
        spySatelliteActive: false,
        defeated: false,
        kills: 0,
        losses: 0,
        buildingsBuilt: 0,
        buildingsLost: 0,
        oreHarvested: 0,
        queues: { structures: null, defenses: null, infantry: null, vehicles: null },
        unitQueueBacklog: { infantry: [], vehicles: [] },
        primaryBuildings: {},
        superweapons: [],
        unlockedHiddenTech: false,
        powerOutageTimer: 0,
        shroudRevealed: !this.config.fogOfWar,
      };
      this.players[player.id] = player;

      const size = this.mapWidth * this.mapHeight;
      const exp = new Uint8Array(size);
      const vis = new Uint8Array(size);
      if (!this.config.fogOfWar) {
        exp.fill(1);
        vis.fill(1);
      }
      this.fogExplored.set(player.id, exp);
      this.fogVisible.set(player.id, vis);

      // Pick spawn
      let spIdx = slot.spawnIndex;
      if (spIdx < 0 || spIdx >= this.mapDef.spawns.length || usedSpawns.has(spIdx)) {
        const free = availableSpawns.filter((i) => !usedSpawns.has(i));
        spIdx = free.length > 0 ? free[0] : slot.slotIndex % this.mapDef.spawns.length;
      }
      usedSpawns.add(spIdx);
      const sp = this.mapDef.spawns[spIdx];

      // Unholy Alliance mode: give ALL THREE MCVs (China + Allies + Soviets)!!
      if (this.config.mode === 'unholy') {
        this.spawnUnit('mcv_china', player.id, sp.x, sp.y);
        this.spawnUnit('mcv_allied', player.id, sp.x - 2.5, sp.y + 1.5);
        this.spawnUnit('mcv_soviet', player.id, sp.x + 2.5, sp.y + 1.5);
      } else {
        // Spawn starting MCV (ready to press D or double click to deploy!)
        this.spawnUnit(getStartingMcvId(camp), player.id, sp.x + 0.5, sp.y + 0.5);
      }

      // Spawn starting combat units based on config.unitCount
      const starterInf = camp === 'china' ? 'pla_soldier' : camp === 'allies' ? 'gi' : 'conscript';
      const starterTank = camp === 'china' ? 'type99' : camp === 'allies' ? 'grizzly' : 'rhino';
      for (let i = 0; i < this.config.unitCount; i++) {
        const angle = (i / Math.max(1, this.config.unitCount)) * Math.PI * 2;
        const ux = sp.x + 0.5 + Math.cos(angle) * 3.0;
        const uy = sp.y + 0.5 + Math.sin(angle) * 3.0;
        if (this.config.mode === 'meatgrinder' || i % 2 === 0) {
          this.spawnUnit(starterInf, player.id, ux, uy);
        } else {
          this.spawnUnit(starterTank, player.id, ux, uy);
        }
      }
    }
  }

  public getOwnedCamps(playerId: string): Set<CampId> {
    const camps = new Set<CampId>();
    const p = this.players[playerId];
    if (p) camps.add(p.camp);
    for (const b of this.buildings) {
      if (b.ownerId !== playerId) continue;
      if (b.defId === 'conyard_china') camps.add('china');
      if (b.defId === 'conyard_allied') camps.add('allies');
      if (b.defId === 'conyard_soviet') camps.add('soviets');
    }
    return camps;
  }

  public isAlly(p1: string, p2: string): boolean {
    if (p1 === p2) return true;
    if (p1 === 'neutral' || p2 === 'neutral') return false;
    const a = this.players[p1];
    const b = this.players[p2];
    if (!a || !b) return false;
    return a.team > 0 && a.team === b.team;
  }

  public isHostile(p1: string, p2: string): boolean {
    if (p1 === p2) return false;
    if (p1 === 'neutral' || p2 === 'neutral') return false;
    return !this.isAlly(p1, p2);
  }

  public spawnBuilding(
    defId: string,
    ownerId: string,
    tileX: number,
    tileY: number,
    instant = false
  ): BuildingEntity | null {
    const def = BUILDINGS[defId];
    if (!def) return null;

    const id = this.nextEntityId++;
    const b: BuildingEntity = {
      id,
      kind: 'building',
      defId,
      ownerId,
      tileX,
      tileY,
      width: def.width,
      height: def.height,
      x: tileX + def.width / 2,
      y: tileY + def.height / 2,
      hp: def.maxHp,
      maxHp: def.maxHp,
      veterancy: 0,
      xp: 0,
      ironCurtainTimer: 0,
      chronoFreezeTimer: 0,
      ivanBombTimer: 0,
      terrorDroneInside: false,
      mindControlledBy: null,
      turretAngle: Math.PI * 0.25,
      attackCooldown: 0,
      repairing: false,
      garrisonedIds: [],
      buildAnim: instant ? 1 : 0.05,
      fireFlash: 0,
    };

    // Mark footprint tiles
    for (let dy = 0; dy < def.height; dy++) {
      for (let dx = 0; dx < def.width; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        if (tx >= 0 && ty >= 0 && tx < this.mapWidth && ty < this.mapHeight) {
          const tIdx = ty * this.mapWidth + tx;
          this.tiles[tIdx].buildingId = id;
          this.tiles[tIdx].tree = false;
        }
      }
    }

    this.buildings.push(b);

    // Register primary buildings & superweapons & Refinery free miner
    const player = this.players[ownerId];
    if (player) {
      player.buildingsBuilt++;
      if (def.isBarracks && !player.primaryBuildings.barracks) player.primaryBuildings.barracks = id;
      if (def.isWarFactory && !player.primaryBuildings.warFactory) player.primaryBuildings.warFactory = id;
      if (def.isShipyard && !player.primaryBuildings.shipyard) player.primaryBuildings.shipyard = id;
      if (def.isAirpad && !player.primaryBuildings.airpad) player.primaryBuildings.airpad = id;

      if (def.superweapon) {
        const baseCd = def.superweaponCooldown ?? 150;
        const cd = this.config.mode === 'superweapon' ? Math.round(baseCd * 0.45) : baseCd;
        player.superweapons.push({
          type: def.superweapon,
          buildingId: id,
          cooldown: cd,
          remaining: cd,
          ready: false,
        });
        if (def.superweapon === 'nuke' || def.superweapon === 'lightning') {
          this.pushAlert('all', `警告：${player.name} 已建成 ${def.name}！`, 'warning', 'superweapon_detected', b.x, b.y);
        }
      }

      // Free Ore Miner when Ore Refinery is built!
      if (def.isRefinery) {
        const minerId = getMinerForCamp(player.camp);
        const spawn = this.findFreeTileAround(b.tileX, b.tileY, b.width, b.height, 'land');
        const miner = this.spawnUnit(minerId, ownerId, spawn.x, spawn.y);
        if (miner) miner.harvestState = 'seeking';
      }
    }

    this.recomputePlayerPower(ownerId);
    return b;
  }

  public spawnUnit(defId: string, ownerId: string, x: number, y: number): UnitEntity | null {
    const def = UNITS[defId];
    if (!def) return null;

    const u: UnitEntity = {
      id: this.nextEntityId++,
      kind: 'unit',
      defId,
      ownerId,
      x: Math.max(0.5, Math.min(this.mapWidth - 0.5, x)),
      y: Math.max(0.5, Math.min(this.mapHeight - 0.5, y)),
      hp: def.maxHp,
      maxHp: def.maxHp,
      veterancy: 0,
      xp: 0,
      ironCurtainTimer: 0,
      chronoFreezeTimer: 0,
      ivanBombTimer: 0,
      terrorDroneInside: false,
      mindControlledBy: null,
      angle: Math.PI * 0.25,
      turretAngle: Math.PI * 0.25,
      vx: 0,
      vy: 0,
      targetX: null,
      targetY: null,
      path: [],
      attackTargetId: null,
      forceAttackPos: null,
      attackMoveTarget: null,
      guardPos: null,
      attackCooldown: 0,
      deployed: false,
      disguisedAs: def.abilities.includes('spy') ? 'conscript' : null,
      harvestState: def.abilities.includes('harvester') ? 'seeking' : undefined,
      cargoOre: 0,
      cargoGems: 0,
      passengers: [],
      mindControllingId: null,
      fireFlash: 0,
      moveOrderStuckTicks: 0,
      isAirborne: def.domain === 'air',
      altitude: def.domain === 'air' ? 1.0 : 0,
    };

    // Spy infiltration veteran promotion bonus!
    const owner = this.players[ownerId];
    if (owner?.unlockedHiddenTech && def.category !== 'naval') {
      u.veterancy = 1;
    }

    this.units.push(u);

    if (defId === 'kirov') {
      this.pushAlert('all', `警报：基洛夫空艇已升空！(Kirov Reporting!)`, 'warning', 'kirov_reporting', u.x, u.y);
    }

    return u;
  }

  public canPlaceBuilding(playerId: string, defId: string, tileX: number, tileY: number): boolean {
    const def = BUILDINGS[defId];
    if (!def) return false;
    if (tileX < 0 || tileY < 0 || tileX + def.width > this.mapWidth || tileY + def.height > this.mapHeight) {
      return false;
    }

    // Check every footprint tile
    for (let dy = 0; dy < def.height; dy++) {
      for (let dx = 0; dx < def.width; dx++) {
        const t = this.tiles[(tileY + dy) * this.mapWidth + (tileX + dx)];
        if (t.buildingId !== null) return false;
        const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
        if (def.waterOnly) {
          if (!isWater) return false;
        } else {
          if (isWater || t.terrain === 'cliff' || t.terrain === 'bridge') return false;
        }
      }
    }

    // Check no units blocking footprint (except air units)
    const cx = tileX + def.width / 2;
    const cy = tileY + def.height / 2;
    for (const u of this.units) {
      if (u.isAirborne) continue;
      if (u.x >= tileX - 0.3 && u.x <= tileX + def.width + 0.3 && u.y >= tileY - 0.3 && u.y <= tileY + def.height + 0.3) {
        return false;
      }
    }

    // Check build radius from own (or ally if buildOffAlly) buildings
    const radius = def.waterOnly ? BUILD_RADIUS_TILES + 8 : BUILD_RADIUS_TILES;
    let inRange = false;
    for (const b of this.buildings) {
      if (b.ownerId === playerId || (this.config.buildOffAlly && this.isAlly(playerId, b.ownerId))) {
        const bDef = BUILDINGS[b.defId];
        if (bDef?.isWall || bDef?.isTechNeutral) continue;
        if (Math.hypot(b.x - cx, b.y - cy) <= radius + Math.max(b.width, b.height) * 0.5) {
          inRange = true;
          break;
        }
      }
    }
    return inRange;
  }

  public executeCommand(playerId: string, cmd: PlayerCommand): void {
    const player = this.players[playerId];
    if (!player || player.defeated || this.winnerTeamOrPlayer) return;

    switch (cmd.type) {
      case 'move': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        const count = units.length;
        units.forEach((u, i) => {
          const def = UNITS[u.defId];
          if (!def) return;
          if (u.deployed && def.abilities.includes('deploy_sandbag')) {
            u.deployed = false; // Auto undeploy on move order!
          }
          if (u.deployed && def.abilities.includes('deploy_rad')) {
            u.deployed = false;
          }
          const offset = this.getFormationOffset(i, count);
          const gx = Math.max(0.5, Math.min(this.mapWidth - 0.5, cmd.x + offset.x));
          const gy = Math.max(0.5, Math.min(this.mapHeight - 0.5, cmd.y + offset.y));

          // Chrono Legionnaire teleports!
          if (def.abilities.includes('chrono_move')) {
            const dist = Math.hypot(gx - u.x, gy - u.y);
            if (dist > 1.5 && isTilePassable(this.tiles, this.mapWidth, this.mapHeight, Math.floor(gx), Math.floor(gy), def.domain)) {
              this.addEffect('chrono_warp', u.x, u.y, undefined, undefined, 1.0, '#448aff', 0.45);
              u.x = gx;
              u.y = gy;
              u.chronoFreezeTimer = Math.min(3.5, dist * 0.12);
              this.addEffect('chrono_warp', gx, gy, undefined, undefined, 1.0, '#80d8ff', 0.45);
              u.path = [];
              return;
            }
          }

          u.attackTargetId = null;
          u.forceAttackPos = null;
          u.attackMoveTarget = null;
          u.guardPos = null;
          u.captureTargetId = null;
          u.enterTargetId = null;
          u.targetX = gx;
          u.targetY = gy;
          if (u.harvestState) u.harvestState = 'idle';
          u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, gx, gy, def.domain);
        });
        break;
      }

      case 'attack_move': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        units.forEach((u, i) => {
          const def = UNITS[u.defId];
          if (!def) return;
          if (u.deployed) u.deployed = false;
          const offset = this.getFormationOffset(i, units.length);
          const gx = Math.max(0.5, Math.min(this.mapWidth - 0.5, cmd.x + offset.x));
          const gy = Math.max(0.5, Math.min(this.mapHeight - 0.5, cmd.y + offset.y));
          u.attackTargetId = null;
          u.forceAttackPos = null;
          u.attackMoveTarget = { x: gx, y: gy };
          u.targetX = gx;
          u.targetY = gy;
          u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, gx, gy, def.domain);
        });
        break;
      }

      case 'attack_target': {
        const target = this.getEntityById(cmd.targetId);
        if (!target) break;
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          const def = UNITS[u.defId];
          if (!def) continue;
          // Special: Engineer/Spy targeting a building!
          if (target.kind === 'building' && (def.abilities.includes('engineer') || def.abilities.includes('spy'))) {
            u.captureTargetId = target.id;
            u.attackTargetId = null;
            u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain, target.id);
            continue;
          }
          // Harvester targeting ore? Handled in move/click
          if (u.deployed && Math.hypot(target.x - u.x, target.y - u.y) > (def.deployedWeapon?.range ?? 6)) {
            u.deployed = false;
          }
          u.attackTargetId = target.id;
          u.forceAttackPos = null;
          u.attackMoveTarget = null;
          u.captureTargetId = null;
        }
        break;
      }

      case 'force_attack': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          u.attackTargetId = null;
          u.forceAttackPos = { x: cmd.x, y: cmd.y };
        }
        break;
      }

      case 'stop': {
        for (const u of this.getOwnedUnits(playerId, cmd.unitIds)) {
          u.path = [];
          u.targetX = null;
          u.targetY = null;
          u.attackTargetId = null;
          u.forceAttackPos = null;
          u.attackMoveTarget = null;
          u.captureTargetId = null;
          u.enterTargetId = null;
        }
        break;
      }

      case 'guard': {
        for (const u of this.getOwnedUnits(playerId, cmd.unitIds)) {
          u.guardPos = { x: u.x, y: u.y };
          u.path = [];
          u.attackMoveTarget = null;
        }
        break;
      }

      case 'scatter': {
        for (const u of this.getOwnedUnits(playerId, cmd.unitIds)) {
          const def = UNITS[u.defId];
          if (!def) continue;
          if (u.deployed) u.deployed = false;
          const ang = this.rng.range(0, Math.PI * 2);
          const gx = Math.max(1, Math.min(this.mapWidth - 2, u.x + Math.cos(ang) * 2.5));
          const gy = Math.max(1, Math.min(this.mapHeight - 2, u.y + Math.sin(ang) * 2.5));
          u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, gx, gy, def.domain);
        }
        break;
      }

      case 'deploy': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          const def = UNITS[u.defId];
          if (!def) continue;

          // MCV -> Deploy into Construction Yard!
          if (def.abilities.includes('deploy_mcv')) {
            const camp: CampId = u.defId === 'mcv_china' ? 'china' : u.defId === 'mcv_allied' ? 'allies' : 'soviets';
            const cyId = getStartingConYardId(camp);
            const cyDef = BUILDINGS[cyId];
            const tx = Math.max(0, Math.min(this.mapWidth - cyDef.width, Math.floor(u.x - 1)));
            const ty = Math.max(0, Math.min(this.mapHeight - cyDef.height, Math.floor(u.y - 1)));
            // Check clear tiles (ignore self MCV)
            let ok = true;
            for (let dy = 0; dy < cyDef.height; dy++) {
              for (let dx = 0; dx < cyDef.width; dx++) {
                const t = this.tiles[(ty + dy) * this.mapWidth + (tx + dx)];
                if (t.buildingId !== null || t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'cliff' || t.terrain === 'bridge') {
                  ok = false;
                }
              }
            }
            if (ok) {
              this.removeUnit(u.id, false);
              const cy = this.spawnBuilding(cyId, playerId, tx, ty, false);
              if (cy) {
                cy.hp = Math.round((u.hp / u.maxHp) * cy.maxHp);
                this.pushAlert(playerId, '建造厂已展开！建筑菜单已解锁', 'success', 'construction_complete', cy.x, cy.y);
              }
            } else {
              this.pushAlert(playerId, '此地形无法展开基地车，请移至平坦空地！', 'warning', 'cannot_deploy', u.x, u.y);
            }
            continue;
          }

          // PLA Soldier / GI -> Deploy sandbag bunker!
          if (def.abilities.includes('deploy_sandbag')) {
            u.deployed = !u.deployed;
            if (u.deployed) {
              u.path = [];
              u.targetX = null;
              u.targetY = null;
            }
            continue;
          }

          // Iraq Desolator -> Deploy radiation field!
          if (def.abilities.includes('deploy_rad')) {
            u.deployed = !u.deployed;
            if (u.deployed) {
              u.path = [];
              this.spawnRadiationZone(playerId, u.x, u.y, 4.8, 12, 34);
            }
            continue;
          }

          // Transport / IFV -> Unload passengers!
          if (def.abilities.includes('transport') && u.passengers.length > 0) {
            this.evacuateTransport(u);
            continue;
          }

          // Yuri -> Psychic Wave!
          if (def.abilities.includes('mind_control')) {
            this.addEffect('mind_link', u.x, u.y, undefined, undefined, 4.5, '#d500f9', 0.6);
            for (const other of this.units) {
              if (this.isHostile(playerId, other.ownerId) && UNITS[other.defId]?.category === 'infantry') {
                if (Math.hypot(other.x - u.x, other.y - u.y) <= 4.5) {
                  this.applyDamage(other, 140, 'sa', playerId, u.id);
                }
              }
            }
            continue;
          }

          // Harvester -> Resume auto harvesting!
          if (def.abilities.includes('harvester')) {
            u.harvestState = 'seeking';
          }
        }
        break;
      }

      case 'pack_mcv': {
        if (!this.config.mcvRepacks) {
          this.pushAlert(playerId, '当前对局未开启“基地重新部署”规则！', 'warning');
          break;
        }
        const b = this.buildings.find((x) => x.id === cmd.buildingId && x.ownerId === playerId);
        if (b && BUILDINGS[b.defId]?.isConYard) {
          const camp: CampId = b.defId === 'conyard_china' ? 'china' : b.defId === 'conyard_allied' ? 'allies' : 'soviets';
          const hpRatio = b.hp / b.maxHp;
          const x = b.x;
          const y = b.y;
          this.removeBuilding(b.id, false);
          const mcv = this.spawnUnit(getStartingMcvId(camp), playerId, x, y);
          if (mcv) mcv.hp = Math.max(100, Math.round(mcv.maxHp * hpRatio));
        }
        break;
      }

      case 'enter_target': {
        const target = this.getEntityById(cmd.targetId);
        if (!target) break;
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          const def = UNITS[u.defId];
          if (!def) continue;
          if (target.kind === 'building') {
            const bDef = BUILDINGS[target.defId];
            if (def.abilities.includes('engineer') || def.abilities.includes('spy')) {
              u.captureTargetId = target.id;
              u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain, target.id);
            } else if (bDef?.garrisonCapacity && def.abilities.includes('garrison_capable')) {
              u.enterTargetId = target.id;
              u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain, target.id);
            }
          } else if (target.kind === 'unit' && target.ownerId === playerId) {
            const tDef = UNITS[target.defId];
            if (tDef?.cargoCapacity && target.passengers.length < tDef.cargoCapacity && def.category === 'infantry') {
              u.enterTargetId = target.id;
              u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain);
            }
          }
        }
        break;
      }

      case 'evacuate': {
        const ent = this.getEntityById(cmd.entityId);
        if (!ent) break;
        if (ent.kind === 'unit' && ent.ownerId === playerId) {
          this.evacuateTransport(ent);
        } else if (ent.kind === 'building' && (ent.garrisonOwnerId === playerId || ent.ownerId === playerId)) {
          this.evacuateBuilding(ent);
        }
        break;
      }

      case 'set_rally': {
        const b = this.buildings.find((x) => x.id === cmd.buildingId && x.ownerId === playerId);
        if (b) {
          b.rallyX = cmd.x;
          b.rallyY = cmd.y;
        }
        break;
      }

      case 'set_primary': {
        const b = this.buildings.find((x) => x.id === cmd.buildingId && x.ownerId === playerId);
        if (b) {
          const def = BUILDINGS[b.defId];
          if (def?.isBarracks) player.primaryBuildings.barracks = b.id;
          if (def?.isWarFactory) player.primaryBuildings.warFactory = b.id;
          if (def?.isShipyard) player.primaryBuildings.shipyard = b.id;
          if (def?.isAirpad) player.primaryBuildings.airpad = b.id;
          this.pushAlert(playerId, `已设置 ${def?.name} 为主生产建筑`, 'info');
        }
        break;
      }

      case 'queue_start': {
        this.handleQueueStart(player, cmd.defId, cmd.count ?? 1);
        break;
      }

      case 'queue_pause': {
        const q = player.queues[cmd.tab];
        if (q && !q.ready) q.paused = !q.paused;
        break;
      }

      case 'queue_cancel': {
        const q = player.queues[cmd.tab];
        if (q) {
          player.credits += Math.round(q.costPaid);
          if (cmd.cancelAll && (cmd.tab === 'infantry' || cmd.tab === 'vehicles')) {
            player.unitQueueBacklog[cmd.tab] = [];
            player.queues[cmd.tab] = null;
          } else if ((cmd.tab === 'infantry' || cmd.tab === 'vehicles') && player.unitQueueBacklog[cmd.tab].length > 0) {
            const nextId = player.unitQueueBacklog[cmd.tab].shift()!;
            player.queues[cmd.tab] = null;
            this.startUnitProduction(player, nextId, cmd.tab);
          } else {
            player.queues[cmd.tab] = null;
          }
        }
        break;
      }

      case 'place_building': {
        const def = BUILDINGS[cmd.defId];
        if (!def) break;
        const q = player.queues[def.tab];
        if (!q || q.defId !== cmd.defId || !q.ready) break;
        if (!this.canPlaceBuilding(playerId, cmd.defId, cmd.tileX, cmd.tileY)) {
          this.pushAlert(playerId, '无法在此处建造建筑！', 'warning', 'cannot_deploy');
          break;
        }
        player.queues[def.tab] = null;
        const b = this.spawnBuilding(cmd.defId, playerId, cmd.tileX, cmd.tileY, false);
        if (b) {
          this.addEffect('muzzle', b.x, b.y, undefined, undefined, 1.5, '#ffe082', 0.3);
        }
        break;
      }

      case 'sell_building': {
        const b = this.buildings.find((x) => x.id === cmd.buildingId && x.ownerId === playerId);
        if (!b) break;
        const def = BUILDINGS[b.defId];
        if (!def || def.isTechNeutral) break;
        const refund = Math.round(def.cost * SELL_REFUND_RATIO * (0.4 + 0.6 * (b.hp / b.maxHp)));
        player.credits += refund;
        const sx = b.x;
        const sy = b.y;
        this.removeBuilding(b.id, false);
        // Classic RA2: selling a building spawns 1~2 infantry survivors!
        if (!def.isWall) {
          const infId = player.camp === 'china' ? 'pla_soldier' : player.camp === 'allies' ? 'gi' : 'conscript';
          this.spawnUnit(infId, playerId, sx, sy);
        }
        this.addEffect('text_popup', sx, sy, undefined, undefined, 1, '#ffd54f', 1.2, `+$${refund}`);
        break;
      }

      case 'toggle_repair': {
        const b = this.buildings.find((x) => x.id === cmd.buildingId && x.ownerId === playerId);
        if (b && b.hp < b.maxHp) {
          b.repairing = !b.repairing;
        }
        break;
      }

      case 'fire_superweapon': {
        this.fireSuperweapon(player, cmd.swType, cmd.x, cmd.y, cmd.x2, cmd.y2);
        break;
      }

      case 'surrender': {
        this.defeatPlayer(player, '主动投降');
        break;
      }
    }
  }

  private handleQueueStart(player: PlayerState, defId: string, count: number): void {
    const ownedCamps = this.getOwnedCamps(player.id);
    const ownedDefs = new Set(this.buildings.filter((b) => b.ownerId === player.id).map((b) => b.defId));

    const bDef = BUILDINGS[defId];
    if (bDef) {
      if (!canFactionBuildDef(bDef, ownedCamps, player.country, this.config.superweapons, this.config.mode)) return;
      if (!hasPrerequisites(bDef.prerequisites, ownedDefs, ownedCamps, true)) return;
      const cur = player.queues[bDef.tab];
      if (cur) {
        if (cur.paused && cur.defId === defId) cur.paused = false;
        return;
      }
      player.queues[bDef.tab] = {
        defId,
        tab: bDef.tab,
        progress: 0,
        costPaid: 0,
        totalCost: bDef.cost,
        buildTime: bDef.buildTime,
        paused: false,
        ready: false,
        count: 1,
      };
      return;
    }

    const uDef = UNITS[defId];
    if (uDef) {
      if (!canFactionBuildDef(uDef, ownedCamps, player.country, this.config.superweapons, this.config.mode)) return;
      if (!hasPrerequisites(uDef.prerequisites, ownedDefs, ownedCamps)) return;
      const tab = uDef.tab;
      const cur = player.queues[tab];
      if (!cur) {
        this.startUnitProduction(player, defId, tab);
        for (let i = 1; i < count; i++) {
          if (player.unitQueueBacklog[tab].length < 25) player.unitQueueBacklog[tab].push(defId);
        }
      } else {
        if (cur.paused && cur.defId === defId) {
          cur.paused = false;
        } else {
          for (let i = 0; i < count; i++) {
            if (player.unitQueueBacklog[tab].length < 25) player.unitQueueBacklog[tab].push(defId);
          }
        }
      }
    }
  }

  private startUnitProduction(player: PlayerState, defId: string, tab: 'infantry' | 'vehicles'): void {
    const uDef = UNITS[defId];
    if (!uDef) return;
    const hasIndPlant = this.buildings.some((b) => b.ownerId === player.id && BUILDINGS[b.defId]?.isIndustrialPlant);
    const discount = hasIndPlant && (uDef.category === 'vehicle' || uDef.category === 'naval') ? 0.75 : 1.0;
    const totalCost = Math.round(uDef.cost * discount);
    player.queues[tab] = {
      defId,
      tab,
      progress: 0,
      costPaid: 0,
      totalCost,
      buildTime: uDef.buildTime,
      paused: false,
      ready: false,
      count: 1,
    };
  }

  private fireSuperweapon(
    player: PlayerState,
    swType: SuperweaponType,
    x: number,
    y: number,
    x2?: number,
    y2?: number
  ): void {
    const sw = player.superweapons.find((s) => s.type === swType && s.ready);
    if (!sw) return;

    const srcBuilding = this.buildings.find((b) => b.id === sw.buildingId);
    sw.ready = false;
    sw.remaining = sw.cooldown;

    if (swType === 'nuke') {
      const sx = srcBuilding ? srcBuilding.x : x;
      const sy = srcBuilding ? srcBuilding.y : y;
      this.incomingNukes.push({
        ownerId: player.id,
        startX: sx,
        startY: sy,
        targetX: x,
        targetY: y,
        remainingSec: 5.0,
        totalSec: 5.0,
      });
      this.pushAlert('all', `警告！检测到核弹发射！(Nuclear Launch Detected!)`, 'danger', 'nuke_launched', x, y);
      this.addEffect('radar_ping', x, y, undefined, undefined, 6, '#76ff03', 5.0);
    } else if (swType === 'lightning') {
      this.activeStorms.push({
        ownerId: player.id,
        x,
        y,
        remainingSec: 12.0,
        nextStrikeSec: 0.2,
      });
      this.pushAlert('all', `警告！检测到气象闪电风暴！(Lightning Storm Created!)`, 'danger', 'lightning_storm', x, y);
      this.addEffect('lightning_storm', x, y, undefined, undefined, 7, '#00e5ff', 12.0);
      this.addEffect('radar_ping', x, y, undefined, undefined, 7, '#00e5ff', 4.0);
    } else if (swType === 'iron_curtain') {
      this.addEffect('iron_curtain', x, y, undefined, undefined, 3.8, '#d50000', 1.2);
      for (const u of [...this.units]) {
        if (Math.hypot(u.x - x, u.y - y) <= 3.8) {
          const def = UNITS[u.defId];
          if (def?.category === 'infantry') {
            this.removeUnit(u.id, true);
          } else {
            u.ironCurtainTimer = 25;
          }
        }
      }
      for (const b of this.buildings) {
        if (Math.hypot(b.x - x, b.y - y) <= 3.8) {
          b.ironCurtainTimer = 25;
        }
      }
      this.pushAlert(player.id, '铁幕护盾已激活（25秒无敌）！', 'success', 'iron_curtain', x, y);
    } else if (swType === 'chronosphere') {
      const destX = x2 ?? x;
      const destY = y2 ?? y;
      this.addEffect('chrono_warp', x, y, undefined, undefined, 3.5, '#448aff', 1.0);
      this.addEffect('chrono_warp', destX, destY, undefined, undefined, 3.5, '#80d8ff', 1.0);
      const targets = this.units.filter((u) => Math.hypot(u.x - x, u.y - y) <= 3.5 && !u.isAirborne);
      for (const u of targets) {
        const def = UNITS[u.defId];
        if (!def) continue;
        if (def.category === 'infantry') {
          this.removeUnit(u.id, true);
          continue;
        }
        const nx = Math.max(1, Math.min(this.mapWidth - 2, destX + (u.x - x)));
        const ny = Math.max(1, Math.min(this.mapHeight - 2, destY + (u.y - y)));
        const tile = this.tiles[Math.floor(ny) * this.mapWidth + Math.floor(nx)];
        const isWater = tile.terrain === 'water' || tile.terrain === 'deep_water';
        // Classic RA2 Chrono kill: tanks dropped in water or ships dropped on land die instantly!
        if ((def.domain === 'land' && isWater) || (def.domain === 'water' && !isWater)) {
          this.removeUnit(u.id, true);
          this.addEffect('water_splash', nx, ny, undefined, undefined, 1.5, '#80d8ff', 0.6);
        } else {
          u.x = nx;
          u.y = ny;
          u.path = [];
        }
      }
      this.pushAlert(player.id, '超时空传送完成！', 'success', 'chronosphere', destX, destY);
    } else if (swType === 'paratroopers') {
      const infId = player.camp === 'china' ? 'pla_soldier' : player.camp === 'allies' ? 'gi' : 'conscript';
      const dropCount = player.country === 'usa' ? 8 : 6;
      for (let i = 0; i < dropCount; i++) {
        const ang = (i / dropCount) * Math.PI * 2;
        const ux = Math.max(1, Math.min(this.mapWidth - 2, x + Math.cos(ang) * 1.8));
        const uy = Math.max(1, Math.min(this.mapHeight - 2, y + Math.sin(ang) * 1.8));
        this.spawnUnit(infId, player.id, ux, uy);
      }
      this.addEffect('radar_ping', x, y, undefined, undefined, 3, '#ffd54f', 1.5);
      this.pushAlert(player.id, `空降部队已抵达指定战区（${dropCount}名伞兵）！`, 'success', 'reinforcements', x, y);
    }
  }

  // ============================================================
  // MAIN SIMULATION TICK (20 Hz)
  // ============================================================
  public step(): void {
    if (this.paused || this.winnerTeamOrPlayer) return;

    const speedMult = 0.55 + this.config.gameSpeed * 0.15; // speed 3 => 1.0x, speed 6 => 1.45x
    const dt = SIM_DT * speedMult;
    this.tick++;
    this.timeSec += dt;

    // 1. Update Players: Power Outages, Production Queues, Superweapons
    for (const p of Object.values(this.players)) {
      if (p.defeated) continue;
      if (p.powerOutageTimer > 0) {
        p.powerOutageTimer = Math.max(0, p.powerOutageTimer - dt);
        this.recomputePlayerPower(p.id);
      }
      this.updateProduction(p, dt);
      this.updateSuperweapons(p, dt);
    }

    // 2. Neutral Tech & Building Updates (Oil Derrick, Hospital, Ore Drills, Defense Turrets, Repairs)
    this.updateBuildings(dt);

    // 3. Units Update (Movement, Harvesting, Combat, Special Abilities, Crushing)
    this.updateUnits(dt);

    // 4. Projectiles Update
    this.updateProjectiles(dt);

    // 5. Active Superweapons (Incoming Nukes, Lightning Storms) & Radiation Zones
    this.updateActiveSuperweapons(dt);
    this.updateRadiationZones(dt);

    // 6. Random Crates
    if (this.config.crates) {
      this.updateCrates(dt);
    }

    // 7. Age visual effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].age += dt;
      if (this.effects[i].age >= this.effects[i].duration) {
        this.effects.splice(i, 1);
      }
    }

    // Keep recent alerts bounded
    if (this.alerts.length > 40) {
      this.alerts.splice(0, this.alerts.length - 40);
    }

    // 8. AI Controllers
    for (const p of Object.values(this.players)) {
      if (p.isAI && !p.defeated) {
        this.ai.update(this, p);
      }
    }

    // 9. Campaign Scripted Reinforcements & Objectives
    if (this.config.mode === 'campaign') {
      this.updateCampaign();
    }

    // 10. Fog of War refresh (every 4 ticks = 5Hz)
    if (this.tick % 4 === 0 && this.config.fogOfWar) {
      this.updateFogOfWar();
    }

    // 11. Victory / Defeat Check (every 20 ticks = 1Hz)
    if (this.tick % 20 === 0 && this.tick > 40) {
      this.checkVictoryConditions();
    }
  }

  private updateProduction(p: PlayerState, dt: number): void {
    const myBuildings = this.buildings.filter((b) => b.ownerId === p.id);
    const powerFactor = p.lowPower ? 0.5 : 1.0;

    for (const tab of ['structures', 'defenses', 'infantry', 'vehicles'] as BuildTab[]) {
      const q = p.queues[tab];
      if (!q || q.paused || q.ready) continue;

      // Multi-factory build speed bonus!
      let factoryCount = 1;
      if (tab === 'infantry') {
        factoryCount = Math.max(1, myBuildings.filter((b) => BUILDINGS[b.defId]?.isBarracks).length);
      } else if (tab === 'vehicles') {
        const uDef = UNITS[q.defId];
        if (uDef?.isNaval) {
          factoryCount = Math.max(1, myBuildings.filter((b) => BUILDINGS[b.defId]?.isShipyard).length);
        } else if (uDef?.category === 'aircraft' && uDef.id !== 'kirov') {
          factoryCount = Math.max(1, myBuildings.filter((b) => BUILDINGS[b.defId]?.isAirpad).length);
        } else {
          factoryCount = Math.max(1, myBuildings.filter((b) => BUILDINGS[b.defId]?.isWarFactory).length);
        }
      }
      const multiBonus = 1 + (factoryCount - 1) * 0.35;

      const deltaProg = (dt / Math.max(0.5, q.buildTime)) * powerFactor * multiBonus;
      const targetCost = Math.min(q.totalCost, (q.progress + deltaProg) * q.totalCost);
      const needed = Math.max(0, targetCost - q.costPaid);

      if (p.credits >= needed) {
        p.credits -= needed;
        q.costPaid += needed;
        q.progress = Math.min(1, q.progress + deltaProg);
      } else if (p.credits > 0 && needed > 0) {
        const ratio = p.credits / needed;
        q.costPaid += p.credits;
        p.credits = 0;
        q.progress = Math.min(1, q.progress + deltaProg * ratio);
      }

      if (q.progress >= 0.999) {
        q.progress = 1;
        if (tab === 'structures' || tab === 'defenses') {
          q.ready = true;
          this.pushAlert(p.id, `${BUILDINGS[q.defId]?.name} 建造就绪，请点击地图部署！`, 'success', 'construction_complete');
        } else {
          // Spawn unit!
          this.spawnFinishedUnit(p, q.defId);
          const nextId = p.unitQueueBacklog[tab].shift();
          p.queues[tab] = null;
          if (nextId) {
            this.startUnitProduction(p, nextId, tab);
          }
        }
      }
    }
  }

  private spawnFinishedUnit(p: PlayerState, defId: string): void {
    const def = UNITS[defId];
    if (!def) return;

    let factory: BuildingEntity | undefined;
    if (def.category === 'infantry' || def.id === 'rocketeer') {
      factory =
        this.buildings.find((b) => b.id === p.primaryBuildings.barracks && b.ownerId === p.id) ??
        this.buildings.find((b) => b.ownerId === p.id && BUILDINGS[b.defId]?.isBarracks);
    } else if (def.isNaval) {
      factory =
        this.buildings.find((b) => b.id === p.primaryBuildings.shipyard && b.ownerId === p.id) ??
        this.buildings.find((b) => b.ownerId === p.id && BUILDINGS[b.defId]?.isShipyard);
    } else if (def.isAircraft && def.id !== 'kirov') {
      factory =
        this.buildings.find((b) => b.id === p.primaryBuildings.airpad && b.ownerId === p.id) ??
        this.buildings.find((b) => b.ownerId === p.id && BUILDINGS[b.defId]?.isAirpad);
    } else {
      factory =
        this.buildings.find((b) => b.id === p.primaryBuildings.warFactory && b.ownerId === p.id) ??
        this.buildings.find((b) => b.ownerId === p.id && BUILDINGS[b.defId]?.isWarFactory);
    }

    if (!factory) {
      p.credits += def.cost;
      return;
    }

    const pos = this.findFreeTileAround(factory.tileX, factory.tileY, factory.width, factory.height, def.domain);
    const u = this.spawnUnit(defId, p.id, pos.x, pos.y);
    if (u && factory.rallyX !== undefined && factory.rallyY !== undefined && !def.abilities.includes('harvester')) {
      this.executeCommand(p.id, { type: 'move', unitIds: [u.id], x: factory.rallyX, y: factory.rallyY });
    }

    // Soviet / China Cloning Vats: FREE CLONE for every infantry trained!!
    if (def.category === 'infantry') {
      const cloningVat = this.buildings.find((b) => b.ownerId === p.id && BUILDINGS[b.defId]?.isCloningVat);
      if (cloningVat) {
        const cPos = this.findFreeTileAround(cloningVat.tileX, cloningVat.tileY, cloningVat.width, cloningVat.height, def.domain);
        const clone = this.spawnUnit(defId, p.id, cPos.x, cPos.y);
        if (clone && factory.rallyX !== undefined && factory.rallyY !== undefined) {
          this.executeCommand(p.id, { type: 'move', unitIds: [clone.id], x: factory.rallyX, y: factory.rallyY });
        }
      }
    }

    this.pushAlert(p.id, `${def.name} 训练完成`, 'info', 'unit_ready');
  }

  private updateSuperweapons(p: PlayerState, dt: number): void {
    // Remove superweapons whose building was destroyed
    p.superweapons = p.superweapons.filter((sw) => this.buildings.some((b) => b.id === sw.buildingId && b.ownerId === p.id));
    if (p.lowPower) return;

    for (const sw of p.superweapons) {
      if (sw.ready) continue;
      sw.remaining = Math.max(0, sw.remaining - dt);
      if (sw.remaining <= 0) {
        sw.ready = true;
        const names: Record<SuperweaponType, string> = {
          nuke: '核导弹已就绪！',
          lightning: '闪电风暴已就绪！',
          iron_curtain: '铁幕装置已就绪！',
          chronosphere: '超时空传送仪已就绪！',
          paratroopers: '空降部队已就绪！',
          spy_satellite: '间谍卫星已上线！',
        };
        this.pushAlert(p.id, names[sw.type], 'success', 'superweapon_ready');
      }
    }
  }

  private updateBuildings(dt: number): void {
    const isOilTick = this.tick % 40 === 0; // Every 2s
    const isOreRegrowTick = this.tick % 80 === 0; // Every 4s
    const isHospitalTick = this.tick % 20 === 0; // Every 1s

    for (const b of [...this.buildings]) {
      const def = BUILDINGS[b.defId];
      if (!def) continue;

      if (b.buildAnim < 1) b.buildAnim = Math.min(1, b.buildAnim + dt * 1.4);
      if (b.fireFlash > 0) b.fireFlash = Math.max(0, b.fireFlash - dt * 4);
      if (b.ironCurtainTimer > 0) b.ironCurtainTimer = Math.max(0, b.ironCurtainTimer - dt);
      if (b.attackCooldown > 0) b.attackCooldown = Math.max(0, b.attackCooldown - dt);

      // Crazy Ivan bomb timer!
      if (b.ivanBombTimer > 0) {
        b.ivanBombTimer -= dt;
        if (b.ivanBombTimer <= 0) {
          this.detonateSplash(b.x, b.y, 2.5, 450, 'he', 'neutral', 0);
          this.addEffect('c4_blast', b.x, b.y, undefined, undefined, 2.5, '#ff9100', 0.7);
        }
      }

      // Active repair wrench
      const owner = this.players[b.ownerId];
      if (b.repairing && owner && b.hp < b.maxHp) {
        const healHp = Math.min(b.maxHp - b.hp, 45 * dt);
        const cost = healHp * REPAIR_COST_PER_HP;
        if (owner.credits >= cost) {
          owner.credits -= cost;
          b.hp += healHp;
        }
        if (b.hp >= b.maxHp) {
          b.hp = b.maxHp;
          b.repairing = false;
        }
      }

      // Oil Derrick passive income!
      if (def.techType === 'oil_derrick' && owner && isOilTick) {
        owner.credits += def.incomePerTick ?? 25;
        this.addEffect('text_popup', b.x, b.y - 0.5, undefined, undefined, 1, '#ffd54f', 0.9, `+$${def.incomePerTick ?? 25}`);
      }

      // Tech Hospital heals all owner infantry!
      if (def.techType === 'hospital' && owner && isHospitalTick) {
        for (const u of this.units) {
          if (u.ownerId === owner.id && UNITS[u.defId]?.category === 'infantry' && u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + 10);
          }
        }
      }

      // Ore Drill regrows nearby ore!
      if (def.techType === 'ore_drill' && isOreRegrowTick) {
        const rx = b.tileX + this.rng.int(-3, 3);
        const ry = b.tileY + this.rng.int(-3, 3);
        if (rx >= 0 && ry >= 0 && rx < this.mapWidth && ry < this.mapHeight) {
          const idx = ry * this.mapWidth + rx;
          const t = this.tiles[idx];
          if (t.buildingId === null && t.terrain !== 'water' && t.terrain !== 'deep_water' && t.terrain !== 'cliff' && t.terrain !== 'bridge') {
            t.ore = Math.min(100, t.ore + 18);
            this.dirtyTileIndices.add(idx);
          }
        }
      }

      // Service Depot repairs nearby vehicles & clears Terror Drones!
      if (def.isServiceDepot && owner && !owner.lowPower) {
        for (const u of this.units) {
          if (u.ownerId === owner.id && UNITS[u.defId]?.category === 'vehicle' && Math.hypot(u.x - b.x, u.y - b.y) <= 3.2) {
            if (u.terrorDroneInside) {
              u.terrorDroneInside = false;
              this.addEffect('heal_spark', u.x, u.y, undefined, undefined, 1, '#76ff03', 0.6);
              this.pushAlert(owner.id, '维修厂已清除恐怖机器人！', 'success');
            }
            if (u.hp < u.maxHp) {
              const heal = Math.min(u.maxHp - u.hp, 65 * dt);
              const cost = heal * 0.15;
              if (owner.credits >= cost) {
                owner.credits -= cost;
                u.hp += heal;
                if (this.tick % 10 === 0) this.addEffect('heal_spark', u.x, u.y, undefined, undefined, 0.8, '#69f0ae', 0.35);
              }
            }
          }
        }
      }

      // Shipyard repairs nearby friendly ships!
      if (def.isShipyard && owner && this.tick % 10 === 0) {
        for (const u of this.units) {
          if (u.ownerId === owner.id && UNITS[u.defId]?.isNaval && u.hp < u.maxHp && Math.hypot(u.x - b.x, u.y - b.y) <= 4.0) {
            u.hp = Math.min(u.maxHp, u.hp + 20);
          }
        }
      }

      // Garrisoned Urban Building Firing!
      if (def.garrisonCapacity && b.garrisonedIds.length > 0 && b.garrisonOwnerId && b.attackCooldown <= 0) {
        const target = this.findNearestEnemy(b.garrisonOwnerId, b.x, b.y, 8.0, true, false);
        if (target) {
          const dmg = b.garrisonedIds.length * 22;
          this.spawnProjectile(
            b.garrisonOwnerId,
            b.id,
            {
              damage: dmg,
              warhead: 'sa',
              range: 8.0,
              cooldown: 0.45,
              projectileSpeed: 30,
              projectileType: 'bullet',
              canTargetGround: true,
              canTargetAir: false,
            },
            b.x,
            b.y,
            target
          );
          b.attackCooldown = 0.45;
          b.fireFlash = 1;
        }
      }

      // Defense Structure Weapons!
      if (def.weapon && owner && b.attackCooldown <= 0) {
        const needsPower = def.power < 0;
        // Tesla Coil powered by nearby Tesla Trooper bypasses low power AND gains +35% boost!!
        const boostingTroopers = def.isTeslaCoil
          ? this.units.filter(
              (u) =>
                u.ownerId === b.ownerId &&
                UNITS[u.defId]?.abilities.includes('tesla_boost') &&
                Math.hypot(u.x - b.x, u.y - b.y) <= 4.2
            )
          : [];

        if (needsPower && owner.lowPower && boostingTroopers.length === 0) continue;

        const rangeBoost = boostingTroopers.length > 0 ? 1.3 : 1.0;
        const target = this.findNearestEnemy(
          b.ownerId,
          b.x,
          b.y,
          def.weapon.range * rangeBoost,
          def.weapon.canTargetGround,
          def.weapon.canTargetAir,
          def.weapon.minRange ?? 0
        );
        if (!target) continue;

        b.turretAngle = Math.atan2(target.y - b.y, target.x - b.x);
        b.fireFlash = 1;

        // Prism Tower Linking! Nearby friendly Prism Towers shoot support beams into this tower!!
        let damageMult = boostingTroopers.length > 0 ? 1.35 + boostingTroopers.length * 0.25 : 1.0;
        if (def.isPrismTower) {
          const helpers = this.buildings.filter(
            (other) =>
              other.id !== b.id &&
              other.ownerId === b.ownerId &&
              BUILDINGS[other.defId]?.isPrismTower &&
              other.attackCooldown <= 0.4 &&
              Math.hypot(other.x - b.x, other.y - b.y) <= 7.5
          );
          const linkCount = Math.min(4, helpers.length);
          for (let i = 0; i < linkCount; i++) {
            const h = helpers[i];
            h.attackCooldown = def.weapon.cooldown * 0.85;
            h.fireFlash = 1;
            this.addEffect('prism_beam', h.x, h.y - 0.4, b.x, b.y - 0.4, 1, '#b3e5fc', 0.35, undefined, 1);
            damageMult += 0.75;
          }
        }

        // Visual Tesla boost arc from Tesla Trooper -> Tesla Coil
        for (const tp of boostingTroopers.slice(0, 2)) {
          this.addEffect('tesla_arc', tp.x, tp.y, b.x, b.y - 0.4, 1, '#80d8ff', 0.3);
        }

        const boostedWeapon: WeaponDef = { ...def.weapon, damage: Math.round(def.weapon.damage * damageMult) };
        this.fireWeapon(b.ownerId, b.id, boostedWeapon, b.x, b.y, target, b.veterancy, damageMult > 1.3 ? 2 : 1);
        b.attackCooldown = def.weapon.cooldown;
      }
    }
  }

  private updateUnits(dt: number): void {
    for (const u of [...this.units]) {
      if (!this.units.includes(u)) continue; // Died earlier this tick
      const def = UNITS[u.defId];
      if (!def) continue;

      if (u.fireFlash > 0) u.fireFlash = Math.max(0, u.fireFlash - dt * 5);
      if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      if (u.ironCurtainTimer > 0) u.ironCurtainTimer = Math.max(0, u.ironCurtainTimer - dt);

      // Chrono freeze stun
      if (u.chronoFreezeTimer > 0) {
        u.chronoFreezeTimer = Math.max(0, u.chronoFreezeTimer - dt);
        continue;
      }

      // Crazy Ivan ticking bomb!
      if (u.ivanBombTimer > 0) {
        u.ivanBombTimer -= dt;
        if (u.ivanBombTimer <= 0) {
          this.detonateSplash(u.x, u.y, 2.3, 380, 'he', 'neutral', 0);
          this.addEffect('c4_blast', u.x, u.y, undefined, undefined, 2.3, '#ff9100', 0.6);
          if (!this.units.includes(u)) continue;
        }
      }

      // Terror Drone chewing from inside!
      if (u.terrorDroneInside && u.ironCurtainTimer <= 0) {
        u.hp -= 38 * dt;
        if (this.tick % 12 === 0) this.addEffect('muzzle', u.x, u.y, undefined, undefined, 0.7, '#ff5252', 0.2);
        if (u.hp <= 0) {
          const x = u.x;
          const y = u.y;
          this.removeUnit(u.id, true);
          // Terror drone pops back out!
          continue;
        }
      }

      // Veterancy Self-Heal!
      const vet = VETERANCY_BONUSES[u.veterancy];
      if (vet.selfHeal > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + vet.selfHeal * dt);
      }

      // Mirage Tank tree disguise!
      if (def.abilities.includes('mirage_disguise')) {
        u.disguisedAs = u.path.length === 0 && u.fireFlash <= 0 ? 'tree' : null;
      }

      // Desolator deployed radiation pulsing!
      if (u.deployed && def.abilities.includes('deploy_rad') && u.attackCooldown <= 0) {
        this.spawnRadiationZone(u.ownerId, u.x, u.y, 4.8, 5, 34);
        u.attackCooldown = 2.0;
      }

      // Harvester AI
      if (def.abilities.includes('harvester')) {
        this.updateHarvester(u, def, dt);
      }

      // Engineer / Spy capture or infiltrate!
      if (u.captureTargetId) {
        const b = this.buildings.find((x) => x.id === u.captureTargetId);
        if (!b) {
          u.captureTargetId = null;
        } else if (Math.hypot(b.x - u.x, b.y - u.y) <= Math.max(b.width, b.height) * 0.75 + 0.9) {
          this.resolveBuildingSpecialEntry(u, def, b);
          continue;
        }
      }

      // Enter transport or garrison civilian building!
      if (u.enterTargetId) {
        const ent = this.getEntityById(u.enterTargetId);
        if (!ent) {
          u.enterTargetId = null;
        } else if (Math.hypot(ent.x - u.x, ent.y - u.y) <= 1.9) {
          this.resolveEnterTarget(u, ent);
          continue;
        }
      }

      // Movement along path
      if (u.path.length > 0 && !u.deployed) {
        const wp = u.path[0];
        const dx = wp.x - u.x;
        const dy = wp.y - u.y;
        const dist = Math.hypot(dx, dy);
        const speed = def.speed * vet.speed;

        if (dist < 0.25) {
          u.path.shift();
          if (u.path.length === 0) {
            u.vx = 0;
            u.vy = 0;
            u.attackMoveTarget = null;
          }
        } else {
          const stepDist = Math.min(dist, speed * dt);
          const nx = u.x + (dx / dist) * stepDist;
          const ny = u.y + (dy / dist) * stepDist;
          u.angle = Math.atan2(dy, dx);
          if (!u.attackTargetId) u.turretAngle = u.angle;

          // Check passability unless air
          const canMove =
            def.domain === 'air' ||
            isTilePassable(this.tiles, this.mapWidth, this.mapHeight, Math.floor(nx), Math.floor(ny), def.domain, u.captureTargetId ?? u.enterTargetId ?? null);

          if (canMove) {
            u.x = nx;
            u.y = ny;
            u.vx = (dx / dist) * speed;
            u.vy = (dy / dist) * speed;
            u.moveOrderStuckTicks = 0;
          } else {
            u.moveOrderStuckTicks++;
            if (u.moveOrderStuckTicks > 8 && u.targetX !== null && u.targetY !== null) {
              u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, u.targetX, u.targetY, def.domain);
              u.moveOrderStuckTicks = 0;
            }
          }
        }

        // Tank Crushing enemy un-deployed basic infantry!
        if (def.abilities.includes('crusher')) {
          for (const victim of [...this.units]) {
            if (victim.id === u.id || !this.isHostile(u.ownerId, victim.ownerId)) continue;
            const vDef = UNITS[victim.defId];
            if (!vDef || vDef.category !== 'infantry' || vDef.abilities.includes('anti_crush') || victim.deployed) continue;
            if (Math.hypot(victim.x - u.x, victim.y - u.y) < def.radius + vDef.radius) {
              this.removeUnit(victim.id, true);
              this.grantXp(u, 40);
            }
          }
        }
      } else {
        u.vx = 0;
        u.vy = 0;
      }

      // Soft separation steering for non-deployed units so armies don't stack on 1 pixel
      if (!u.deployed && !u.isAirborne && this.tick % 2 === 0) {
        let pushX = 0;
        let pushY = 0;
        for (const other of this.units) {
          if (other.id === u.id || other.isAirborne) continue;
          const oDef = UNITS[other.defId];
          if (!oDef) continue;
          const minDist = (def.radius + oDef.radius) * 0.92;
          const dx = u.x - other.x;
          const dy = u.y - other.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 0.0001 && d2 < minDist * minDist) {
            const d = Math.sqrt(d2);
            const f = (minDist - d) * 0.35;
            pushX += (dx / d) * f;
            pushY += (dy / d) * f;
          }
        }
        if (pushX !== 0 || pushY !== 0) {
          const nx = Math.max(0.5, Math.min(this.mapWidth - 0.5, u.x + pushX));
          const ny = Math.max(0.5, Math.min(this.mapHeight - 0.5, u.y + pushY));
          if (isTilePassable(this.tiles, this.mapWidth, this.mapHeight, Math.floor(nx), Math.floor(ny), def.domain)) {
            u.x = nx;
            u.y = ny;
          }
        }
      }

      // Combat Resolution
      this.updateUnitCombat(u, def, dt);
    }
  }

  private updateUnitCombat(u: UnitEntity, def: UnitDef, _dt: number): void {
    const activeWeapon = this.getEffectiveWeapon(u, def);
    const aaWeapon = def.antiAirWeapon;

    // Special: Repair IFV (IFV carrying an Engineer heals nearby friendly tanks!)
    if (activeWeapon?.warhead === 'repair' && u.attackCooldown <= 0) {
      const injured = this.units.find(
        (other) =>
          other.id !== u.id &&
          this.isAlly(u.ownerId, other.ownerId) &&
          UNITS[other.defId]?.category === 'vehicle' &&
          other.hp < other.maxHp &&
          Math.hypot(other.x - u.x, other.y - u.y) <= activeWeapon.range
      );
      if (injured) {
        injured.hp = Math.min(injured.maxHp, injured.hp + 35);
        injured.terrorDroneInside = false;
        this.addEffect('heal_spark', injured.x, injured.y, u.x, u.y, 1, '#69f0ae', 0.35);
        u.attackCooldown = 0.6;
      }
      return;
    }

    if (!activeWeapon && !aaWeapon) return;

    // Force-fire ground (can destroy bridges!)
    if (u.forceAttackPos && activeWeapon && u.attackCooldown <= 0) {
      const dist = Math.hypot(u.forceAttackPos.x - u.x, u.forceAttackPos.y - u.y);
      if (dist <= activeWeapon.range) {
        u.turretAngle = Math.atan2(u.forceAttackPos.y - u.y, u.forceAttackPos.x - u.x);
        this.spawnGroundProjectile(u.ownerId, u.id, activeWeapon, u.x, u.y, u.forceAttackPos.x, u.forceAttackPos.y, u.veterancy);
        u.attackCooldown = activeWeapon.cooldown / VETERANCY_BONUSES[u.veterancy].fireRate;
        u.fireFlash = 1;
      } else if (u.path.length === 0 && !u.deployed) {
        u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, u.forceAttackPos.x, u.forceAttackPos.y, def.domain);
      }
      return;
    }

    let target: UnitEntity | BuildingEntity | null = null;
    if (u.attackTargetId !== null) {
      target = this.getEntityById(u.attackTargetId);
      if (!target || target.hp <= 0) {
        u.attackTargetId = null;
        target = null;
      }
    }

    // Auto-acquire enemies when idle, guarding, or attack-moving
    if (!target && (!u.path.length || u.attackMoveTarget || u.deployed || u.guardPos)) {
      const searchRange = Math.max(activeWeapon?.range ?? 0, aaWeapon?.range ?? 0, def.sight * 0.9);
      const canGround = Boolean(activeWeapon?.canTargetGround);
      const canAir = Boolean(activeWeapon?.canTargetAir || aaWeapon?.canTargetAir);
      target = this.findNearestEnemy(u.ownerId, u.x, u.y, searchRange, canGround, canAir, 0, def.abilities.includes('detect_spy'));
    }

    if (!target) return;

    const targetIsAir = target.kind === 'unit' && target.isAirborne;
    const chosenWeapon = targetIsAir && aaWeapon ? aaWeapon : activeWeapon;
    if (!chosenWeapon) return;
    if (targetIsAir && !chosenWeapon.canTargetAir) return;
    if (!targetIsAir && !chosenWeapon.canTargetGround) return;

    const dist = Math.hypot(target.x - u.x, target.y - u.y);
    const effectiveRange = chosenWeapon.range + (target.kind === 'building' ? Math.max(target.width, target.height) * 0.45 : 0);

    // Special: Tanya / China SEAL C4 on Buildings!
    if (def.abilities.includes('c4_building') && target.kind === 'building') {
      if (dist <= Math.max(target.width, target.height) * 0.7 + 0.8) {
        this.addEffect('c4_blast', target.x, target.y, undefined, undefined, 2.5, '#ff5252', 0.75);
        this.applyDamage(target, target.maxHp * 2, 'c4', u.ownerId, u.id);
        this.grantXp(u, 120);
        u.attackTargetId = null;
        return;
      } else if (u.path.length === 0) {
        u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain, target.id);
        return;
      }
    }

    // Special: Suicide Nuke / Terrorist!
    if (def.abilities.includes('suicide_nuke') && dist <= chosenWeapon.range + 0.8) {
      this.detonateSplash(u.x, u.y, chosenWeapon.splash ?? 3, chosenWeapon.damage, chosenWeapon.warhead, u.ownerId, u.id);
      this.addEffect(chosenWeapon.warhead === 'nuke' ? 'nuke_blast' : 'explosion_large', u.x, u.y, undefined, undefined, chosenWeapon.splash ?? 3, '#76ff03', 1.2);
      if (chosenWeapon.warhead === 'nuke') {
        this.spawnRadiationZone(u.ownerId, u.x, u.y, 4.5, 16, 26);
      }
      this.removeUnit(u.id, true);
      return;
    }

    // Special: Terror Drone jumps into enemy vehicle!
    if (def.abilities.includes('terror_drone') && target.kind === 'unit' && UNITS[target.defId]?.category === 'vehicle') {
      if (dist <= 1.6) {
        target.terrorDroneInside = true;
        this.removeUnit(u.id, false);
        this.pushAlert(target.ownerId, '警报：恐怖机器人已钻入我方战车！请送往维修厂！', 'warning', undefined, target.x, target.y);
        return;
      }
    }

    // Special: Yuri Mind Control!
    if (def.abilities.includes('mind_control') && target.kind === 'unit') {
      if (dist <= chosenWeapon.range && u.attackCooldown <= 0) {
        const tDef = UNITS[target.defId];
        if (tDef && !tDef.abilities.includes('mind_control') && !tDef.abilities.includes('harvester') && !tDef.abilities.includes('detect_spy') && !target.isAirborne) {
          // Release previous controlled unit
          if (u.mindControllingId) {
            const prev = this.units.find((x) => x.id === u.mindControllingId);
            if (prev && prev.originalOwnerId) {
              prev.ownerId = prev.originalOwnerId;
              prev.mindControlledBy = null;
            }
          }
          target.originalOwnerId = target.ownerId;
          target.ownerId = u.ownerId;
          target.mindControlledBy = u.id;
          target.attackTargetId = null;
          u.mindControllingId = target.id;
          u.attackCooldown = 2.5;
          this.addEffect('mind_link', u.x, u.y, target.x, target.y, 1, '#e040fb', 0.9);
          this.pushAlert(target.originalOwnerId, `警报：我方 ${tDef.name} 已被尤里心灵控制！`, 'warning', undefined, target.x, target.y);
          return;
        }
      }
    }

    // Special: Crazy Ivan plants bomb!
    if (def.abilities.includes('crazy_ivan') && dist <= chosenWeapon.range && u.attackCooldown <= 0) {
      target.ivanBombTimer = 4.0;
      u.attackCooldown = chosenWeapon.cooldown;
      this.addEffect('text_popup', target.x, target.y - 0.5, undefined, undefined, 1, '#ff9100', 1.2, '💣 4s!');
      return;
    }

    // If out of range, chase target if explicitly ordered or attack-moving
    if (dist > effectiveRange) {
      if ((u.attackTargetId !== null || u.attackMoveTarget !== null) && !u.deployed && this.tick % 12 === (u.id % 12)) {
        u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, target.x, target.y, def.domain, target.kind === 'building' ? target.id : null);
      }
      return;
    }

    // Stop moving when in firing range during attack-move or explicit attack
    if ((u.attackTargetId !== null || u.attackMoveTarget !== null) && !def.isAircraft) {
      u.path = [];
    }

    u.turretAngle = Math.atan2(target.y - u.y, target.x - u.x);

    if (u.attackCooldown <= 0) {
      const vet = VETERANCY_BONUSES[u.veterancy];
      const dmgWeapon: WeaponDef = { ...chosenWeapon, damage: Math.round(chosenWeapon.damage * vet.damage) };
      this.fireWeapon(u.ownerId, u.id, dmgWeapon, u.x, u.y, target, u.veterancy);
      u.attackCooldown = chosenWeapon.cooldown / vet.fireRate;
      u.fireFlash = 1;
    }
  }

  private getEffectiveWeapon(u: UnitEntity, def: UnitDef): WeaponDef | undefined {
    // IFV Morphing!
    if (def.abilities.includes('ifv_morph') && u.passengers.length > 0) {
      const pId = u.passengers[0].defId;
      if (pId === 'engineer' || pId === 'china_engineer') {
        return {
          damage: 35,
          warhead: 'repair',
          range: 3.5,
          cooldown: 0.6,
          projectileType: 'repair',
          canTargetGround: true,
          canTargetAir: false,
        };
      }
      if (pId === 'sniper') {
        return { ...UNITS.sniper.weapon!, range: 11.0 };
      }
      if (pId === 'tesla_trooper') {
        return { ...UNITS.tesla_trooper.weapon!, damage: 72, range: 6.2 };
      }
      if (pId === 'pla_soldier' || pId === 'gi' || pId === 'conscript') {
        return {
          damage: 34,
          warhead: 'sa',
          range: 6.5,
          cooldown: 0.3,
          projectileSpeed: 28,
          projectileType: 'bullet',
          canTargetGround: true,
          canTargetAir: false,
        };
      }
      if (pId === 'chrono_legionnaire') {
        return { ...UNITS.chrono_legionnaire.weapon!, damage: 75, range: 7.2 };
      }
    }

    if (u.deployed && def.deployedWeapon) return def.deployedWeapon;
    return def.weapon;
  }

  private fireWeapon(
    ownerId: string,
    sourceId: number,
    weapon: WeaponDef,
    sx: number,
    sy: number,
    target: UnitEntity | BuildingEntity,
    veterancy: 0 | 1 | 2,
    beamPower = 1
  ): void {
    const burst = weapon.burst ?? 1;

    // Instant Beam / Hitscan Weapons (Prism, Tesla, Laser, Chrono, Rad, Melee)
    if (!weapon.projectileSpeed || weapon.projectileType === 'prism' || weapon.projectileType === 'tesla' || weapon.projectileType === 'laser' || weapon.projectileType === 'chrono' || weapon.projectileType === 'rad' || weapon.projectileType === 'melee') {
      if (weapon.projectileType === 'prism') {
        this.addEffect('prism_beam', sx, sy - 0.3, target.x, target.y - 0.2, 1, veterancy === 2 ? '#ff8a80' : '#e1f5fe', 0.35, undefined, beamPower);
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
        // Prism Beam Refraction onto nearby enemies!
        const refractCount = weapon.refractCount ?? 3;
        const nearby = this.findNearbyEnemies(ownerId, target.x, target.y, 4.2, target.id).slice(0, refractCount);
        for (const n of nearby) {
          this.addEffect('prism_beam', target.x, target.y - 0.2, n.x, n.y - 0.2, 1, '#80d8ff', 0.28, undefined, 0.7);
          this.applyDamage(n, Math.round(weapon.damage * 0.55), weapon.warhead, ownerId, sourceId);
        }
      } else if (weapon.projectileType === 'tesla') {
        this.addEffect('tesla_arc', sx, sy - 0.3, target.x, target.y - 0.2, 1, veterancy === 2 ? '#ffd54f' : '#40c4ff', 0.32, undefined, beamPower);
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
      } else if (weapon.projectileType === 'laser') {
        this.addEffect('prism_beam', sx, sy - 0.2, target.x, target.y - 0.2, 1, '#ff7043', 0.25, undefined, 1);
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
      } else if (weapon.projectileType === 'chrono') {
        this.addEffect('prism_beam', sx, sy - 0.2, target.x, target.y - 0.2, 1, '#448aff', 0.3, undefined, 0.8);
        if (target.kind === 'unit') target.chronoFreezeTimer = Math.max(target.chronoFreezeTimer, 1.0);
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
      } else if (weapon.projectileType === 'rad') {
        this.addEffect('rad_pulse', sx, sy, target.x, target.y, 1, '#76ff03', 0.35);
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
      } else {
        this.applyDamage(target, weapon.damage, weapon.warhead, ownerId, sourceId);
      }
      return;
    }

    for (let i = 0; i < burst; i++) {
      const jitter = burst > 1 ? (i - (burst - 1) / 2) * 0.28 : 0;
      this.spawnProjectile(ownerId, sourceId, weapon, sx + jitter, sy + jitter * 0.5, target, veterancy === 2);
    }
  }

  private spawnProjectile(
    ownerId: string,
    sourceId: number,
    weapon: WeaponDef,
    sx: number,
    sy: number,
    target: UnitEntity | BuildingEntity,
    isElite = false
  ): void {
    const color = isElite
      ? '#ff5252'
      : weapon.projectileType === 'rocket' || weapon.projectileType === 'v3'
      ? '#ffab40'
      : weapon.projectileType === 'sonic'
      ? '#80deea'
      : weapon.projectileType === 'torpedo'
      ? '#4fc3f7'
      : '#fff59d';

    this.projectiles.push({
      id: this.nextEntityId++,
      ownerId,
      sourceId,
      type: weapon.projectileType,
      warhead: weapon.warhead,
      damage: weapon.damage,
      splash: weapon.splash ?? 0,
      x: sx,
      y: sy,
      startX: sx,
      startY: sy,
      targetX: target.x,
      targetY: target.y,
      targetId: target.id,
      speed: weapon.projectileSpeed ?? 24,
      progress: 0,
      arcHeight: weapon.projectileType === 'v3' ? 4.5 : weapon.projectileType === 'bomb' ? 2.5 : weapon.projectileType === 'shell' ? 0.8 : 0.25,
      color,
      isElite,
    });
  }

  private spawnGroundProjectile(
    ownerId: string,
    sourceId: number,
    weapon: WeaponDef,
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    veterancy: 0 | 1 | 2
  ): void {
    this.projectiles.push({
      id: this.nextEntityId++,
      ownerId,
      sourceId,
      type: weapon.projectileType,
      warhead: weapon.warhead,
      damage: weapon.damage,
      splash: Math.max(weapon.splash ?? 0, 1.0),
      x: sx,
      y: sy,
      startX: sx,
      startY: sy,
      targetX: tx,
      targetY: ty,
      targetId: null,
      speed: weapon.projectileSpeed ?? 22,
      progress: 0,
      arcHeight: weapon.projectileType === 'v3' ? 4.5 : 0.9,
      color: veterancy === 2 ? '#ff5252' : '#ffe082',
      isElite: veterancy === 2,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      // Homing rockets follow moving target
      if (p.targetId !== null && (p.type === 'rocket' || p.type === 'torpedo' || p.type === 'flak')) {
        const t = this.getEntityById(p.targetId);
        if (t) {
          p.targetX = t.x;
          p.targetY = t.y;
        }
      }

      const totalDist = Math.max(0.2, Math.hypot(p.targetX - p.startX, p.targetY - p.startY));
      p.progress += (p.speed * dt) / totalDist;
      p.x = p.startX + (p.targetX - p.startX) * Math.min(1, p.progress);
      p.y = p.startY + (p.targetY - p.startY) * Math.min(1, p.progress);

      if (p.progress >= 1) {
        this.projectiles.splice(i, 1);
        if (p.splash > 0) {
          this.detonateSplash(p.targetX, p.targetY, p.splash, p.damage, p.warhead, p.ownerId, p.sourceId);
        } else if (p.targetId !== null) {
          const target = this.getEntityById(p.targetId);
          if (target) this.applyDamage(target, p.damage, p.warhead, p.ownerId, p.sourceId);
        }

        // Visual hit explosion & crater/bridge damage!
        const expKind =
          p.type === 'v3' || p.type === 'bomb'
            ? 'explosion_large'
            : p.type === 'shell' || p.type === 'rocket'
            ? 'explosion_med'
            : 'explosion_small';
        this.addEffect(expKind, p.targetX, p.targetY, undefined, undefined, Math.max(0.7, p.splash), p.color, expKind === 'explosion_large' ? 0.65 : 0.35);

        this.damageTileAt(Math.floor(p.targetX), Math.floor(p.targetY), p.damage, p.warhead);
      }
    }
  }

  private damageTileAt(tx: number, ty: number, damage: number, warhead: string): void {
    if (tx < 0 || ty < 0 || tx >= this.mapWidth || ty >= this.mapHeight) return;
    const idx = ty * this.mapWidth + tx;
    const tile = this.tiles[idx];
    if (warhead === 'he' || warhead === 'nuke' || warhead === 'ap') {
      tile.scorch = Math.min(1, (tile.scorch ?? 0) + 0.35);
      this.dirtyTileIndices.add(idx);
    }
    if (tile.terrain === 'bridge' && tile.bridgeIntact && (warhead === 'he' || warhead === 'nuke' || warhead === 'c4')) {
      tile.bridgeHp = (tile.bridgeHp ?? 600) - damage;
      if (tile.bridgeHp <= 0) {
        tile.bridgeIntact = false;
        this.dirtyTileIndices.add(idx);
        this.addEffect('explosion_large', tx + 0.5, ty + 0.5, undefined, undefined, 2.2, '#ff7043', 0.8);
        // Destroy any land unit standing on broken bridge tile!
        for (const u of [...this.units]) {
          if (!u.isAirborne && UNITS[u.defId]?.domain === 'land' && Math.floor(u.x) === tx && Math.floor(u.y) === ty) {
            this.removeUnit(u.id, true);
          }
        }
      }
    }
  }

  private detonateSplash(
    x: number,
    y: number,
    radius: number,
    damage: number,
    warhead: WeaponDef['warhead'],
    ownerId: string,
    sourceId: number
  ): void {
    for (const u of [...this.units]) {
      if (u.isAirborne && warhead !== 'aa' && warhead !== 'nuke') continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d <= radius) {
        const falloff = 1 - (d / (radius + 0.5)) * 0.65;
        this.applyDamage(u, Math.round(damage * falloff), warhead, ownerId, sourceId);
      }
    }
    for (const b of [...this.buildings]) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d <= radius + Math.max(b.width, b.height) * 0.4) {
        const falloff = 1 - Math.min(0.65, (d / (radius + 1.5)) * 0.55);
        this.applyDamage(b, Math.round(damage * falloff), warhead, ownerId, sourceId);
      }
    }
  }

  public applyDamage(
    target: UnitEntity | BuildingEntity,
    rawDamage: number,
    warhead: WeaponDef['warhead'],
    attackerOwnerId: string,
    attackerEntityId: number
  ): void {
    if (target.hp <= 0) return;
    if (target.ironCurtainTimer > 0 && warhead !== 'nuke') return;

    let armor = target.kind === 'building' ? BUILDINGS[target.defId]?.armor ?? 'steel' : UNITS[target.defId]?.armor ?? 'light';
    if (target.kind === 'unit' && target.deployed && armor === 'none') armor = 'flak';

    const mult = DAMAGE_MATRIX[warhead]?.[armor] ?? 1.0;
    const vetArmor = target.kind === 'unit' ? VETERANCY_BONUSES[target.veterancy].armor : 1.0;
    const dmg = Math.max(1, Math.round(rawDamage * mult * vetArmor));

    target.hp -= dmg;

    // Alert player if base building is under attack!
    if (target.kind === 'building' && target.ownerId !== 'neutral' && this.tick % 90 === 0) {
      this.pushAlert(target.ownerId, '警报：我方基地正在遭受攻击！', 'danger', 'base_under_attack', target.x, target.y);
    }

    if (target.hp <= 0) {
      const attacker = this.getEntityById(attackerEntityId);
      const xpWorth = target.kind === 'building' ? (BUILDINGS[target.defId]?.cost ?? 400) * 0.25 : (UNITS[target.defId]?.cost ?? 200) * 0.35;
      if (attacker) this.grantXp(attacker, xpWorth);

      const attackerPlayer = this.players[attackerOwnerId];
      if (attackerPlayer && target.ownerId !== attackerOwnerId) {
        attackerPlayer.kills++;
      }

      if (target.kind === 'unit') {
        this.removeUnit(target.id, true);
      } else {
        this.removeBuilding(target.id, true);
      }
    }
  }

  private grantXp(ent: UnitEntity | BuildingEntity, amount: number): void {
    ent.xp += amount;
    const prev = ent.veterancy;
    if (ent.xp >= 550) ent.veterancy = 2; // 3-Star Elite!
    else if (ent.xp >= 200) ent.veterancy = 1; // Veteran!

    if (ent.veterancy > prev) {
      this.addEffect('text_popup', ent.x, ent.y - 0.6, undefined, undefined, 1, '#ffd700', 1.4, ent.veterancy === 2 ? '★★★ 三星精英!' : '★ 晋升老兵!');
      if (ent.veterancy === 2) {
        this.pushAlert(ent.ownerId, '单位晋升为三星精英！', 'success', 'unit_promoted', ent.x, ent.y);
      }
    }
  }

  private updateHarvester(u: UnitEntity, def: UnitDef, dt: number): void {
    const cap = def.harvestCapacity ?? 30;
    const owner = this.players[u.ownerId];
    if (!owner) return;

    if (!u.harvestState) u.harvestState = 'seeking';

    if (u.harvestState === 'seeking') {
      if (u.path.length > 0) return;
      const oreTile = this.findNearestOre(u.x, u.y, def.domain);
      if (oreTile) {
        u.targetX = oreTile.x + 0.5;
        u.targetY = oreTile.y + 0.5;
        u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, oreTile.x + 0.5, oreTile.y + 0.5, def.domain);
        u.harvestState = 'harvesting';
      }
    } else if (u.harvestState === 'harvesting') {
      if (u.path.length > 0) return;
      const tx = Math.max(0, Math.min(this.mapWidth - 1, Math.floor(u.x)));
      const ty = Math.max(0, Math.min(this.mapHeight - 1, Math.floor(u.y)));
      const idx = ty * this.mapWidth + tx;
      const tile = this.tiles[idx];

      if (tile.ore > 0 && u.cargoOre + u.cargoGems < cap) {
        const take = Math.min(tile.ore, 11 * dt, cap - (u.cargoOre + u.cargoGems));
        tile.ore -= take;
        if (tile.isGem) u.cargoGems += take;
        else u.cargoOre += take;
        this.dirtyTileIndices.add(idx);
      } else if (u.cargoOre + u.cargoGems >= cap - 0.5) {
        u.harvestState = 'returning';
        const ref = this.findNearestRefinery(u.ownerId, u.x, u.y);
        if (ref) {
          // Chrono Miner teleports straight back to refinery!!
          if (def.abilities.includes('chrono_harvester')) {
            this.addEffect('chrono_warp', u.x, u.y, undefined, undefined, 1.1, '#448aff', 0.45);
            const drop = this.findFreeTileAround(ref.tileX, ref.tileY, ref.width, ref.height, 'land');
            u.x = drop.x;
            u.y = drop.y;
            this.addEffect('chrono_warp', u.x, u.y, undefined, undefined, 1.1, '#80d8ff', 0.45);
            u.harvestState = 'unloading';
          } else {
            u.path = findPath(this.tiles, this.mapWidth, this.mapHeight, u.x, u.y, ref.x, ref.y, def.domain, ref.id);
          }
        }
      } else {
        // Tile depleted, seek next ore tile!
        u.harvestState = 'seeking';
      }
    } else if (u.harvestState === 'returning') {
      const ref = this.findNearestRefinery(u.ownerId, u.x, u.y);
      if (!ref) {
        u.harvestState = 'idle';
        return;
      }
      if (Math.hypot(u.x - ref.x, u.y - ref.y) <= 2.6 || u.path.length === 0) {
        u.harvestState = 'unloading';
      }
    } else if (u.harvestState === 'unloading') {
      const hasPurifier = this.buildings.some((b) => b.ownerId === u.ownerId && BUILDINGS[b.defId]?.isOrePurifier);
      const mult = hasPurifier ? 1.3 : 1.0;
      const earned = Math.round((u.cargoOre * ORE_VALUE_PER_UNIT + u.cargoGems * GEM_VALUE_PER_UNIT) * mult);
      if (earned > 0) {
        owner.credits += earned;
        owner.oreHarvested += earned;
        this.addEffect('text_popup', u.x, u.y - 0.6, undefined, undefined, 1, '#ffd54f', 1.2, `+$${earned}`);
      }
      u.cargoOre = 0;
      u.cargoGems = 0;
      u.harvestState = 'seeking';
    }
  }

  private resolveBuildingSpecialEntry(u: UnitEntity, def: UnitDef, b: BuildingEntity): void {
    const bDef = BUILDINGS[b.defId];
    if (!bDef) return;

    if (def.abilities.includes('engineer')) {
      if (b.ownerId === u.ownerId) {
        b.hp = b.maxHp;
        this.addEffect('heal_spark', b.x, b.y, undefined, undefined, 1.5, '#69f0ae', 0.8);
        this.pushAlert(u.ownerId, `工程师已完全修复 ${bDef.name}！`, 'success');
      } else {
        const oldOwner = b.ownerId;
        b.ownerId = u.ownerId;
        b.hp = b.maxHp;
        this.recomputePlayerPower(oldOwner);
        this.recomputePlayerPower(u.ownerId);
        // Oil Derrick capture bonus $1000!
        if (bDef.techType === 'oil_derrick') {
          this.players[u.ownerId].credits += 1000;
          this.addEffect('text_popup', b.x, b.y - 0.7, undefined, undefined, 1, '#ffd700', 1.6, '占领油井 +$1000!');
        }
        // Tech Airport grants paratroopers!
        if (bDef.superweapon) {
          this.players[u.ownerId].superweapons.push({
            type: bDef.superweapon,
            buildingId: b.id,
            cooldown: bDef.superweaponCooldown ?? 80,
            remaining: 25,
            ready: false,
          });
        }
        this.pushAlert(u.ownerId, `成功占领 ${bDef.name}！`, 'success', 'building_captured', b.x, b.y);
        if (oldOwner !== 'neutral') {
          this.pushAlert(oldOwner, `警报：我方 ${bDef.name} 已被敌方工程师占领！`, 'danger', undefined, b.x, b.y);
        }
      }
      this.removeUnit(u.id, false);
      return;
    }

    // Spy infiltration!
    if (def.abilities.includes('spy') && this.isHostile(u.ownerId, b.ownerId)) {
      const victim = this.players[b.ownerId];
      const spyOwner = this.players[u.ownerId];
      if (victim && spyOwner) {
        if (bDef.isRefinery) {
          const stolen = Math.min(victim.credits, 2000);
          victim.credits -= stolen;
          spyOwner.credits += Math.max(1000, stolen);
          this.addEffect('text_popup', b.x, b.y - 0.6, undefined, undefined, 1, '#ffd700', 1.6, `窃取 $${Math.max(1000, stolen)}!`);
          this.pushAlert(victim.id, '警报：间谍渗透矿厂，资金被窃！', 'danger');
        } else if (bDef.power > 0) {
          victim.powerOutageTimer = 45;
          this.recomputePlayerPower(victim.id);
          this.pushAlert(victim.id, '警报：间谍破坏发电厂，全基地停电 45 秒！', 'danger');
          this.pushAlert(spyOwner.id, '间谍成功切断敌方电力 45 秒！', 'success');
        } else if (bDef.isBarracks || bDef.isWarFactory || bDef.isBattleLab) {
          spyOwner.unlockedHiddenTech = true;
          this.pushAlert(spyOwner.id, '间谍窃取机密！今后生产的新单位全部自动晋升老兵！', 'success');
        } else if (bDef.superweapon) {
          for (const sw of victim.superweapons) {
            if (sw.buildingId === b.id) {
              sw.remaining = sw.cooldown;
              sw.ready = false;
            }
          }
          this.pushAlert(spyOwner.id, '间谍重置了敌方超级武器倒计时！', 'success');
        }
      }
      this.removeUnit(u.id, false);
    }
  }

  private resolveEnterTarget(u: UnitEntity, target: UnitEntity | BuildingEntity): void {
    if (target.kind === 'building') {
      const bDef = BUILDINGS[target.defId];
      if (!bDef?.garrisonCapacity) return;
      if (target.garrisonOwnerId && target.garrisonOwnerId !== u.ownerId && target.garrisonedIds.length > 0) return;
      if (target.garrisonedIds.length >= bDef.garrisonCapacity) return;
      target.garrisonOwnerId = u.ownerId;
      target.garrisonedIds.push(u.defId);
      this.removeUnit(u.id, false);
      this.addEffect('text_popup', target.x, target.y - 0.6, undefined, undefined, 1, '#81d4fa', 1.0, `驻军 ${target.garrisonedIds.length}/${bDef.garrisonCapacity}`);
    } else if (target.kind === 'unit') {
      const tDef = UNITS[target.defId];
      if (!tDef?.cargoCapacity || target.passengers.length >= tDef.cargoCapacity) return;
      target.passengers.push({ defId: u.defId, hp: u.hp, maxHp: u.maxHp, veterancy: u.veterancy });
      this.removeUnit(u.id, false);
    }
  }

  private evacuateTransport(transport: UnitEntity): void {
    while (transport.passengers.length > 0) {
      const p = transport.passengers.pop()!;
      const ang = this.rng.range(0, Math.PI * 2);
      const u = this.spawnUnit(p.defId, transport.ownerId, transport.x + Math.cos(ang) * 1.1, transport.y + Math.sin(ang) * 1.1);
      if (u) {
        u.hp = p.hp;
        u.veterancy = p.veterancy;
      }
    }
  }

  private evacuateBuilding(b: BuildingEntity): void {
    if (!b.garrisonOwnerId) return;
    while (b.garrisonedIds.length > 0) {
      const defId = b.garrisonedIds.pop()!;
      const pos = this.findFreeTileAround(b.tileX, b.tileY, b.width, b.height, 'land');
      this.spawnUnit(defId, b.garrisonOwnerId, pos.x, pos.y);
    }
    b.garrisonOwnerId = undefined;
  }

  private updateActiveSuperweapons(dt: number): void {
    // Incoming Nuclear Missiles!
    for (let i = this.incomingNukes.length - 1; i >= 0; i--) {
      const n = this.incomingNukes[i];
      n.remainingSec -= dt;
      if (n.remainingSec <= 0) {
        this.incomingNukes.splice(i, 1);
        this.detonateSplash(n.targetX, n.targetY, 7.5, 1600, 'nuke', n.ownerId, 0);
        this.addEffect('nuke_blast', n.targetX, n.targetY, undefined, undefined, 7.5, '#76ff03', 3.2);
        this.spawnRadiationZone(n.ownerId, n.targetX, n.targetY, 6.5, 25, 28);
        // Scorch ground!
        for (let dy = -5; dy <= 5; dy++) {
          for (let dx = -5; dx <= 5; dx++) {
            if (Math.hypot(dx, dy) <= 5) {
              this.damageTileAt(Math.floor(n.targetX + dx), Math.floor(n.targetY + dy), 900, 'nuke');
            }
          }
        }
      }
    }

    // Active Lightning Storms!
    for (let i = this.activeStorms.length - 1; i >= 0; i--) {
      const s = this.activeStorms[i];
      s.remainingSec -= dt;
      s.nextStrikeSec -= dt;
      if (s.nextStrikeSec <= 0) {
        s.nextStrikeSec = 0.45;
        const bx = Math.max(1, Math.min(this.mapWidth - 2, s.x + this.rng.range(-5.5, 5.5)));
        const by = Math.max(1, Math.min(this.mapHeight - 2, s.y + this.rng.range(-5.5, 5.5)));
        this.addEffect('lightning_bolt', bx, by, undefined, undefined, 2.2, '#80d8ff', 0.45);
        this.detonateSplash(bx, by, 2.4, 340, 'tesla', s.ownerId, 0);
      }
      if (s.remainingSec <= 0) {
        this.activeStorms.splice(i, 1);
      }
    }
  }

  private spawnRadiationZone(ownerId: string, x: number, y: number, radius: number, ttl: number, dps: number): void {
    this.radiationZones.push({
      id: this.nextEntityId++,
      ownerId,
      x,
      y,
      radius,
      ttl,
      maxTtl: ttl,
      dps,
    });
  }

  private updateRadiationZones(dt: number): void {
    for (let i = this.radiationZones.length - 1; i >= 0; i--) {
      const rz = this.radiationZones[i];
      rz.ttl -= dt;
      if (this.tick % 10 === 0) {
        for (const u of [...this.units]) {
          if (u.isAirborne) continue;
          if (UNITS[u.defId]?.id === 'desolator') continue; // Desolators are immune!
          if (Math.hypot(u.x - rz.x, u.y - rz.y) <= rz.radius) {
            this.applyDamage(u, Math.round(rz.dps * 0.5), 'rad', rz.ownerId, 0);
          }
        }
      }
      if (rz.ttl <= 0) {
        this.radiationZones.splice(i, 1);
      }
    }
  }

  private updateCrates(dt: number): void {
    // Spawn a random crate every ~35 seconds up to 4 active crates
    if (this.tick % 700 === 200 && this.crates.length < 4) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const tx = this.rng.int(4, this.mapWidth - 5);
        const ty = this.rng.int(4, this.mapHeight - 5);
        if (isTilePassable(this.tiles, this.mapWidth, this.mapHeight, tx, ty, 'land')) {
          const kinds: CrateEntity['kind'][] = ['money', 'money', 'veterancy', 'heal', 'reveal', 'unit', 'speed'];
          const kind = kinds[this.rng.int(0, kinds.length - 1)];
          this.crates.push({ id: this.nextEntityId++, x: tx + 0.5, y: ty + 0.5, kind, ttl: 180 });
          break;
        }
      }
    }

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      c.ttl -= dt;
      if (c.ttl <= 0) {
        this.crates.splice(i, 1);
        continue;
      }

      const collector = this.units.find((u) => !u.isAirborne && Math.hypot(u.x - c.x, u.y - c.y) <= 1.2);
      if (collector) {
        this.crates.splice(i, 1);
        const p = this.players[collector.ownerId];
        if (!p) continue;
        if (c.kind === 'money') {
          p.credits += 2000;
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#ffd700', 1.6, '🎁 军费 +$2000!');
        } else if (c.kind === 'veterancy') {
          collector.veterancy = Math.min(2, collector.veterancy + 1) as 0 | 1 | 2;
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#ffd700', 1.6, '🎁 宝箱晋升!');
        } else if (c.kind === 'heal') {
          for (const u of this.units) if (u.ownerId === p.id) u.hp = u.maxHp;
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#69f0ae', 1.6, '🎁 全军满血恢复!');
        } else if (c.kind === 'reveal') {
          p.shroudRevealed = true;
          this.fogExplored.get(p.id)?.fill(1);
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#40c4ff', 1.6, '🎁 全图探索开启!');
        } else if (c.kind === 'unit') {
          const bonusUnits = ['apocalypse', 'prism_tank', 'mirage_tank', 'rhino', 'tesla_tank'];
          const pick = bonusUnits[this.rng.int(0, bonusUnits.length - 1)];
          this.spawnUnit(pick, p.id, c.x + 0.8, c.y + 0.8);
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#ffab40', 1.6, `🎁 获得增援: ${UNITS[pick].name}!`);
        } else {
          collector.ironCurtainTimer = 15;
          this.addEffect('text_popup', c.x, c.y, undefined, undefined, 1, '#ff5252', 1.6, '🎁 护甲强化!');
        }
      }
    }
  }

  private updateCampaign(): void {
    const mission = CAMPAIGN_MISSIONS.find((m) => m.id === this.config.campaignId);
    if (!mission) return;
    const human = Object.values(this.players).find((p) => !p.isAI);
    if (!human) return;

    // Objective 1 check: base built
    const objDeploy = this.campaignObjectives.find((o) => o.id === 'obj_deploy');
    if (objDeploy && !objDeploy.completed) {
      const hasBarracks = this.buildings.some((b) => b.ownerId === human.id && BUILDINGS[b.defId]?.isBarracks);
      const hasRef = this.buildings.some((b) => b.ownerId === human.id && BUILDINGS[b.defId]?.isRefinery);
      if (hasBarracks && hasRef) {
        objDeploy.completed = true;
        this.pushAlert(human.id, '任务目标达成：基地基础设施已就绪！奖励 $3000 军费！', 'success');
        human.credits += 3000;
      }
    }

    // Scripted reinforcements!
    if (!this.campaignReinforcementDone && mission.reinforcementTimeSec && this.timeSec >= mission.reinforcementTimeSec) {
      this.campaignReinforcementDone = true;
      const cy = this.buildings.find((b) => b.ownerId === human.id && BUILDINGS[b.defId]?.isConYard);
      const sx = cy ? cy.x : this.mapDef.spawns[0].x;
      const sy = cy ? cy.y : this.mapDef.spawns[0].y;
      for (let i = 0; i < 4; i++) {
        this.spawnUnit('pla_soldier', human.id, sx + i * 0.8 - 1.2, sy + 3.2);
      }
      this.spawnUnit('type99', human.id, sx - 1.5, sy + 4.2);
      this.spawnUnit('type99', human.id, sx + 1.5, sy + 4.2);
      this.pushAlert(human.id, '总部增援部队已抵达前线！', 'success', 'reinforcements', sx, sy);
    }
  }

  private removeBuilding(id: number, destroyed: boolean): void {
    const idx = this.buildings.findIndex((b) => b.id === id);
    if (idx === -1) return;
    const b = this.buildings[idx];
    const def = BUILDINGS[b.defId];
    this.buildings.splice(idx, 1);

    // Clear footprint
    for (let dy = 0; dy < b.height; dy++) {
      for (let dx = 0; dx < b.width; dx++) {
        const tx = b.tileX + dx;
        const ty = b.tileY + dy;
        if (tx >= 0 && ty >= 0 && tx < this.mapWidth && ty < this.mapHeight) {
          const tIdx = ty * this.mapWidth + tx;
          if (this.tiles[tIdx].buildingId === id) this.tiles[tIdx].buildingId = null;
          if (destroyed) {
            this.tiles[tIdx].scorch = 1;
            this.dirtyTileIndices.add(tIdx);
          }
        }
      }
    }

    if (destroyed) {
      this.addEffect('explosion_large', b.x, b.y, undefined, undefined, Math.max(b.width, b.height), '#ff7043', 0.9);
      const owner = this.players[b.ownerId];
      if (owner) owner.buildingsLost++;

      // Soviet Nuclear Reactor explodes like a mini-nuke on death!
      if (def?.nukeOnDeath) {
        this.detonateSplash(b.x, b.y, 6, 950, 'nuke', 'neutral', 0);
        this.addEffect('nuke_blast', b.x, b.y, undefined, undefined, 5.5, '#76ff03', 2.2);
        this.spawnRadiationZone('neutral', b.x, b.y, 5, 18, 25);
      }
      // Eject garrisoned survivors (half survive)
      if (b.garrisonedIds.length > 0 && b.garrisonOwnerId) {
        const survivors = b.garrisonedIds.slice(0, Math.ceil(b.garrisonedIds.length / 2));
        for (const sId of survivors) {
          this.spawnUnit(sId, b.garrisonOwnerId, b.x + this.rng.range(-1, 1), b.y + this.rng.range(-1, 1));
        }
      }
    }

    this.recomputePlayerPower(b.ownerId);
  }

  private removeUnit(id: number, destroyed: boolean): void {
    const idx = this.units.findIndex((u) => u.id === id);
    if (idx === -1) return;
    const u = this.units[idx];
    this.units.splice(idx, 1);

    // If a Yuri died, release mind-controlled victim!
    if (u.mindControllingId) {
      const victim = this.units.find((x) => x.id === u.mindControllingId);
      if (victim && victim.originalOwnerId) {
        victim.ownerId = victim.originalOwnerId;
        victim.mindControlledBy = null;
      }
    }

    if (destroyed) {
      const def = UNITS[u.defId];
      this.addEffect(def?.category === 'infantry' ? 'explosion_small' : 'explosion_med', u.x, u.y, undefined, undefined, 1.2, '#ff7043', 0.5);
      const owner = this.players[u.ownerId];
      if (owner) owner.losses++;
      if (def?.abilities.includes('suicide_nuke') && u.hp <= 0) {
        this.detonateSplash(u.x, u.y, 3.8, 700, 'nuke', u.ownerId, u.id);
        this.addEffect('nuke_blast', u.x, u.y, undefined, undefined, 4, '#76ff03', 1.4);
      }
    }
  }

  public recomputePlayerPower(playerId: string): void {
    const p = this.players[playerId];
    if (!p) return;
    let prod = 0;
    let cons = 0;
    let hasRadar = false;
    let spySat = false;
    for (const b of this.buildings) {
      if (b.ownerId !== playerId) continue;
      const def = BUILDINGS[b.defId];
      if (!def) continue;
      if (def.power > 0) prod += def.power;
      if (def.power < 0) cons += -def.power;
      if (def.isRadar) hasRadar = true;
      if (def.isSpySatellite) spySat = true;
    }
    if (p.powerOutageTimer > 0) prod = 0;
    const wasLow = p.lowPower;
    p.powerProduced = prod;
    p.powerConsumed = cons;
    p.lowPower = cons > prod;
    p.hasRadar = hasRadar && !p.lowPower;
    p.spySatelliteActive = spySat && !p.lowPower;
    if (p.spySatelliteActive) {
      p.shroudRevealed = true;
      this.fogExplored.get(p.id)?.fill(1);
    }
    if (!wasLow && p.lowPower && this.tick > 20) {
      this.pushAlert(p.id, '警告：电力不足！请建造发电厂！', 'warning', 'low_power');
    }
  }

  private updateFogOfWar(): void {
    const w = this.mapWidth;
    const h = this.mapHeight;

    for (const p of Object.values(this.players)) {
      if (p.defeated) continue;
      const exp = this.fogExplored.get(p.id)!;
      const vis = this.fogVisible.get(p.id)!;
      if (p.spySatelliteActive || !this.config.fogOfWar) {
        exp.fill(1);
        vis.fill(1);
        continue;
      }
      vis.fill(0);

      const reveal = (cx: number, cy: number, r: number) => {
        const r2 = r * r;
        const minX = Math.max(0, Math.floor(cx - r));
        const maxX = Math.min(w - 1, Math.ceil(cx + r));
        const minY = Math.max(0, Math.floor(cy - r));
        const maxY = Math.min(h - 1, Math.ceil(cy + r));
        for (let ty = minY; ty <= maxY; ty++) {
          const dy = ty - cy;
          const row = ty * w;
          for (let tx = minX; tx <= maxX; tx++) {
            const dx = tx - cx;
            if (dx * dx + dy * dy <= r2) {
              exp[row + tx] = 1;
              vis[row + tx] = 1;
            }
          }
        }
      };

      for (const b of this.buildings) {
        if (this.isAlly(p.id, b.ownerId) || b.garrisonOwnerId === p.id) {
          reveal(b.x, b.y, BUILDINGS[b.defId]?.sight ?? 7);
        }
      }
      for (const u of this.units) {
        if (this.isAlly(p.id, u.ownerId)) {
          reveal(u.x, u.y, UNITS[u.defId]?.sight ?? 7);
        }
      }

      // Enemy Gap Generators re-shroud area!
      for (const b of this.buildings) {
        if (this.isHostile(p.id, b.ownerId) && BUILDINGS[b.defId]?.isGapGenerator) {
          const owner = this.players[b.ownerId];
          if (owner && !owner.lowPower) {
            const r = 10;
            const r2 = r * r;
            const minX = Math.max(0, Math.floor(b.x - r));
            const maxX = Math.min(w - 1, Math.ceil(b.x + r));
            const minY = Math.max(0, Math.floor(b.y - r));
            const maxY = Math.min(h - 1, Math.ceil(b.y + r));
            for (let ty = minY; ty <= maxY; ty++) {
              const dy = ty - b.y;
              const row = ty * w;
              for (let tx = minX; tx <= maxX; tx++) {
                const dx = tx - b.x;
                if (dx * dx + dy * dy <= r2) {
                  vis[row + tx] = 0;
                  exp[row + tx] = 0;
                }
              }
            }
          }
        }
      }
    }
  }

  private checkVictoryConditions(): void {
    const alivePlayers: PlayerState[] = [];
    for (const p of Object.values(this.players)) {
      if (p.defeated) continue;
      const myBuildings = this.buildings.filter((b) => b.ownerId === p.id && !BUILDINGS[b.defId]?.isWall);
      const myUnits = this.units.filter((u) => u.ownerId === p.id);
      const hasMcv = myUnits.some((u) => UNITS[u.defId]?.abilities.includes('deploy_mcv'));

      if (this.config.shortGame) {
        if (myBuildings.length === 0 && !hasMcv) {
          this.defeatPlayer(p, '所有建筑已被摧毁');
          continue;
        }
      } else {
        if (myBuildings.length === 0 && myUnits.length === 0) {
          this.defeatPlayer(p, '全军覆没');
          continue;
        }
      }
      alivePlayers.push(p);
    }

    if (alivePlayers.length === 0) {
      this.winnerTeamOrPlayer = 'DRAW';
      return;
    }

    // Check if all alive players are on the same team (or only 1 player remains)
    const first = alivePlayers[0];
    const allAllied = alivePlayers.every((p) => this.isAlly(first.id, p.id));
    if (allAllied && Object.keys(this.players).length > 1) {
      this.winnerTeamOrPlayer = first.team > 0 ? `TEAM_${first.team}` : first.id;
      for (const obj of this.campaignObjectives) obj.completed = true;
    }
  }

  private defeatPlayer(p: PlayerState, reason: string): void {
    if (p.defeated) return;
    p.defeated = true;
    p.defeatedReason = reason;
    // Destroy remaining structures/units
    for (const b of this.buildings.filter((x) => x.ownerId === p.id)) this.removeBuilding(b.id, true);
    for (const u of this.units.filter((x) => x.ownerId === p.id)) this.removeUnit(u.id, true);
    this.pushAlert('all', `${p.name} 已被击败（${reason}）！`, 'warning');
  }

  // ============================================================
  // Helpers & Snapshots
  // ============================================================

  public getEntityById(id: number): UnitEntity | BuildingEntity | null {
    return this.units.find((u) => u.id === id) ?? this.buildings.find((b) => b.id === id) ?? null;
  }

  private getOwnedUnits(playerId: string, ids: number[]): UnitEntity[] {
    const idSet = new Set(ids);
    return this.units.filter((u) => u.ownerId === playerId && idSet.has(u.id));
  }

  public findNearestEnemy(
    playerId: string,
    x: number,
    y: number,
    maxRange: number,
    canGround = true,
    canAir = true,
    minRange = 0,
    canDetectSpy = false
  ): UnitEntity | BuildingEntity | null {
    let best: UnitEntity | BuildingEntity | null = null;
    let bestScore = Infinity;

    for (const u of this.units) {
      if (!this.isHostile(playerId, u.ownerId)) continue;
      if (u.isAirborne && !canAir) continue;
      if (!u.isAirborne && !canGround) continue;
      // Spies & Mirage Tanks & Submarines stealth!
      if (u.disguisedAs && !canDetectSpy && u.fireFlash <= 0) continue;
      if (UNITS[u.defId]?.abilities.includes('submerged') && u.fireFlash <= 0 && !canDetectSpy) {
        // Destroyers and Dolphins detect subs within 7 tiles
        continue;
      }

      const d = Math.hypot(u.x - x, u.y - y);
      if (d <= maxRange && d >= minRange && d < bestScore) {
        bestScore = d;
        best = u;
      }
    }

    if (canGround) {
      for (const b of this.buildings) {
        const hostileOwner = b.garrisonOwnerId ? this.isHostile(playerId, b.garrisonOwnerId) : this.isHostile(playerId, b.ownerId);
        if (!hostileOwner) continue;
        if (BUILDINGS[b.defId]?.isWall) continue;
        const d = Math.hypot(b.x - x, b.y - y) - Math.max(b.width, b.height) * 0.35;
        if (d <= maxRange && d >= minRange && d + 1.5 < bestScore) {
          bestScore = d + 1.5;
          best = b;
        }
      }
    }

    return best;
  }

  private findNearbyEnemies(playerId: string, x: number, y: number, radius: number, excludeId: number): Array<UnitEntity | BuildingEntity> {
    const res: Array<UnitEntity | BuildingEntity> = [];
    for (const u of this.units) {
      if (u.id === excludeId || !this.isHostile(playerId, u.ownerId) || u.isAirborne) continue;
      if (Math.hypot(u.x - x, u.y - y) <= radius) res.push(u);
    }
    for (const b of this.buildings) {
      if (b.id === excludeId || !this.isHostile(playerId, b.ownerId)) continue;
      if (Math.hypot(b.x - x, b.y - y) <= radius + 1) res.push(b);
    }
    return res;
  }

  private findNearestOre(x: number, y: number, domain: UnitDef['domain']): { x: number; y: number } | null {
    let bestX = -1;
    let bestY = -1;
    let bestScore = Infinity;
    for (let ty = 0; ty < this.mapHeight; ty++) {
      for (let tx = 0; tx < this.mapWidth; tx++) {
        const t = this.tiles[ty * this.mapWidth + tx];
        if (t.ore > 5 && t.buildingId === null) {
          const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y) - (t.isGem ? 4 : 0);
          if (d < bestScore) {
            bestScore = d;
            bestX = tx;
            bestY = ty;
          }
        }
      }
    }
    return bestX >= 0 ? { x: bestX, y: bestY } : null;
  }

  private findNearestRefinery(ownerId: string, x: number, y: number): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (b.ownerId === ownerId && BUILDINGS[b.defId]?.isRefinery) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  private findFreeTileAround(
    bx: number,
    by: number,
    bw: number,
    bh: number,
    domain: UnitDef['domain']
  ): { x: number; y: number } {
    for (let r = 1; r <= 4; r++) {
      for (let ty = by - r; ty <= by + bh - 1 + r; ty++) {
        for (let tx = bx - r; tx <= bx + bw - 1 + r; tx++) {
          if (tx >= bx && tx < bx + bw && ty >= by && ty < by + bh) continue;
          if (isTilePassable(this.tiles, this.mapWidth, this.mapHeight, tx, ty, domain)) {
            return { x: tx + 0.5, y: ty + 0.5 };
          }
        }
      }
    }
    return { x: bx + bw / 2, y: by + bh + 0.8 };
  }

  private getFormationOffset(index: number, total: number): { x: number; y: number } {
    if (total <= 1) return { x: 0, y: 0 };
    const cols = Math.ceil(Math.sqrt(total));
    const row = Math.floor(index / cols);
    const col = index % cols;
    return {
      x: (col - (cols - 1) / 2) * 1.15,
      y: (row - (Math.ceil(total / cols) - 1) / 2) * 1.15,
    };
  }

  public addEffect(
    kind: VisualEffect['kind'],
    x: number,
    y: number,
    x2?: number,
    y2?: number,
    radius = 1,
    color = '#fff',
    duration = 0.4,
    text?: string,
    power = 1
  ): void {
    if (this.effects.length > 260) this.effects.shift();
    this.effects.push({
      id: this.nextEffectId++,
      kind,
      x,
      y,
      x2,
      y2,
      radius,
      color,
      text,
      age: 0,
      duration,
      power,
    });
  }

  public pushAlert(
    playerId: string | 'all',
    text: string,
    severity: GameAlert['severity'],
    voiceKey?: string,
    x?: number,
    y?: number
  ): void {
    this.alerts.push({
      id: this.nextAlertId++,
      playerId,
      text,
      voiceKey,
      x,
      y,
      severity,
      tick: this.tick,
    });
  }

  public getFogArrays(playerId: string): { explored: Uint8Array; visible: Uint8Array } | null {
    const explored = this.fogExplored.get(playerId);
    const visible = this.fogVisible.get(playerId);
    if (!explored || !visible) return null;
    return { explored, visible };
  }

  public createSnapshot(forPlayerId?: string, fullOre = false): StateSnapshot {
    const oreDeltas: StateSnapshot['oreDeltas'] = [];
    if (fullOre) {
      for (let i = 0; i < this.tiles.length; i++) {
        const t = this.tiles[i];
        if (t.ore > 0 || t.bridgeIntact === false || (t.scorch ?? 0) > 0) {
          oreDeltas.push({ idx: i, ore: Math.round(t.ore), isGem: t.isGem, bridgeIntact: t.bridgeIntact, scorch: t.scorch });
        }
      }
    } else {
      for (const idx of this.dirtyTileIndices) {
        const t = this.tiles[idx];
        oreDeltas.push({ idx, ore: Math.round(t.ore), isGem: t.isGem, bridgeIntact: t.bridgeIntact, scorch: t.scorch });
      }
    }

    // Encode fog bits compactly (2 bits per tile: 0=shroud, 1=explored, 2=visible)
    let fogBits: string | undefined;
    if (forPlayerId && this.config.fogOfWar) {
      const fog = this.getFogArrays(forPlayerId);
      if (fog) {
        const bytes = new Uint8Array(Math.ceil(this.tiles.length / 4));
        for (let i = 0; i < this.tiles.length; i++) {
          const val = fog.visible[i] ? 2 : fog.explored[i] ? 1 : 0;
          bytes[i >> 2] |= val << ((i & 3) * 2);
        }
        fogBits = encodeBytesBase64(bytes);
      }
    }

    return {
      tick: this.tick,
      timeSec: this.timeSec,
      paused: this.paused,
      winnerTeamOrPlayer: this.winnerTeamOrPlayer,
      players: this.players,
      buildings: this.buildings,
      units: this.units,
      projectiles: this.projectiles,
      crates: this.crates,
      radiationZones: this.radiationZones,
      effects: this.effects,
      alerts: this.alerts.slice(-15),
      oreDeltas,
      fogBits,
      campaignObjectives: this.campaignObjectives.length > 0 ? this.campaignObjectives : undefined,
    };
  }

  public clearDirtyTiles(): void {
    this.dirtyTileIndices.clear();
  }
}

function encodeBytesBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

