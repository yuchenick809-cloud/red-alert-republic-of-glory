import { BUILDINGS, UNITS, canFactionBuildDef, hasPrerequisites } from '../shared/catalog';
import type { AIDifficulty, BuildingEntity, PlayerState, UnitEntity } from '../shared/types';
import type { GameEngine } from './GameEngine';

interface AIBrainState {
  lastBuildTick: number;
  lastTrainTick: number;
  lastAttackTick: number;
  lastDefendTick: number;
  attackWaveSize: number;
  waveNumber: number;
}

export class AIController {
  private brains = new Map<string, AIBrainState>();

  private getBrain(playerId: string, diff: AIDifficulty): AIBrainState {
    let b = this.brains.get(playerId);
    if (!b) {
      b = {
        lastBuildTick: 0,
        lastTrainTick: 0,
        lastAttackTick: 0,
        lastDefendTick: 0,
        attackWaveSize: diff === 'easy' ? 4 : diff === 'medium' ? 7 : 10,
        waveNumber: 0,
      };
      this.brains.set(playerId, b);
    }
    return b;
  }

  public update(engine: GameEngine, player: PlayerState): void {
    if (!player.isAI || player.defeated) return;
    const diff = player.aiDifficulty;
    const brain = this.getBrain(player.id, diff);
    const tick = engine.tick;

    // Thinking cadence by difficulty
    const interval = diff === 'easy' ? 35 : diff === 'medium' ? 18 : 10;
    if (tick % interval !== (player.slotIndex * 3) % interval) return;

    // Slight economy boost for Brutal AI (just like classic Brutal RA2 AI!)
    if (diff === 'brutal' && tick % 60 === 0) {
      player.credits += 120;
    }

    const myBuildings = engine.buildings.filter((b) => b.ownerId === player.id);
    const myUnits = engine.units.filter((u) => u.ownerId === player.id);

    // 1. Deploy any MCVs immediately!
    const mcvs = myUnits.filter((u) => UNITS[u.defId]?.abilities.includes('deploy_mcv'));
    if (mcvs.length > 0 && myBuildings.filter((b) => BUILDINGS[b.defId]?.isConYard).length < 2) {
      for (const mcv of mcvs) {
        engine.executeCommand(player.id, { type: 'deploy', unitIds: [mcv.id] });
      }
      return;
    }

    const conYard = myBuildings.find((b) => BUILDINGS[b.defId]?.isConYard);
    const ownedCamps = engine.getOwnedCamps(player.id);
    const ownedDefIds = new Set(myBuildings.map((b) => b.defId));

    // 2. Auto-repair damaged critical buildings
    for (const b of myBuildings) {
      if (b.hp < b.maxHp * 0.72 && !b.repairing && player.credits > 600) {
        b.repairing = true;
      }
    }

    // 3. Place ready buildings!
    for (const tab of ['structures', 'defenses'] as const) {
      const item = player.queues[tab];
      if (item && item.ready && conYard) {
        const bDef = BUILDINGS[item.defId];
        if (bDef) {
          const spot = this.findPlacementSpot(engine, player.id, bDef.id, conYard);
          if (spot) {
            engine.executeCommand(player.id, {
              type: 'place_building',
              defId: bDef.id,
              tileX: spot.x,
              tileY: spot.y,
            });
          } else {
            // Cancel if truly cannot place (e.g. shipyard on landlocked map)
            engine.executeCommand(player.id, { type: 'queue_cancel', tab });
          }
        }
      }
    }

    // 4. Queue next building according to RA2 build order!
    if (conYard && !player.queues.structures && tick - brain.lastBuildTick >= interval) {
      const nextStruct = this.pickNextStructure(engine, player, myBuildings, ownedDefIds, ownedCamps);
      if (nextStruct) {
        engine.executeCommand(player.id, { type: 'queue_start', defId: nextStruct });
        brain.lastBuildTick = tick;
      }
    }

    // 5. Queue defensive structures & superweapons!
    if (conYard && !player.queues.defenses && player.credits > 900) {
      const nextDef = this.pickNextDefense(engine, player, myBuildings, ownedDefIds, ownedCamps);
      if (nextDef) {
        engine.executeCommand(player.id, { type: 'queue_start', defId: nextDef });
      }
    }

    // 6. Train infantry & vehicles / ships / aircraft!
    const hasBarracks = myBuildings.some((b) => BUILDINGS[b.defId]?.isBarracks);
    const hasWarFactory = myBuildings.some((b) => BUILDINGS[b.defId]?.isWarFactory);
    const hasShipyard = myBuildings.some((b) => BUILDINGS[b.defId]?.isShipyard);
    const hasAirpad = myBuildings.some((b) => BUILDINGS[b.defId]?.isAirpad);

    const maxInf = diff === 'easy' ? 6 : diff === 'medium' ? 12 : 18;
    const maxVeh = diff === 'easy' ? 7 : diff === 'medium' ? 15 : 26;
    const curInf = myUnits.filter((u) => UNITS[u.defId]?.category === 'infantry').length;
    const curVeh = myUnits.filter((u) => UNITS[u.defId]?.category !== 'infantry').length;

    if (hasBarracks && !player.queues.infantry && curInf < maxInf && player.credits >= 300) {
      const infId = this.pickInfantry(engine, player, ownedDefIds, ownedCamps);
      if (infId) {
        engine.executeCommand(player.id, { type: 'queue_start', defId: infId });
      }
    }

    if ((hasWarFactory || hasShipyard || hasAirpad) && !player.queues.vehicles && curVeh < maxVeh && player.credits >= 700) {
      const vehId = this.pickVehicleOrNavalOrAir(engine, player, myUnits, ownedDefIds, ownedCamps, hasShipyard, hasAirpad);
      if (vehId) {
        engine.executeCommand(player.id, { type: 'queue_start', defId: vehId });
      }
    }

    // 7. Deploy PLA Soldiers / GIs when defending near base
    if (conYard) {
      for (const u of myUnits) {
        const def = UNITS[u.defId];
        if (!def) continue;
        if (def.abilities.includes('deploy_sandbag') && !u.deployed) {
          const nearEnemy = engine.findNearestEnemy(u.ownerId, u.x, u.y, 7.5);
          if (nearEnemy && Math.hypot(u.x - conYard.x, u.y - conYard.y) < 16) {
            engine.executeCommand(player.id, { type: 'deploy', unitIds: [u.id] });
          }
        }
        // Undeploy if no enemies nearby and we want to attack
        if (def.abilities.includes('deploy_sandbag') && u.deployed && tick % 80 === 0) {
          const nearEnemy = engine.findNearestEnemy(u.ownerId, u.x, u.y, 11);
          if (!nearEnemy) {
            engine.executeCommand(player.id, { type: 'deploy', unitIds: [u.id] });
          }
        }
      }
    }

    // 8. Fire ready Superweapons at high-value enemy targets!
    for (const sw of player.superweapons) {
      if (!sw.ready) continue;
      if (sw.type === 'nuke' || sw.type === 'lightning') {
        const target = this.pickHighValueEnemyBuilding(engine, player.id);
        if (target) {
          engine.executeCommand(player.id, {
            type: 'fire_superweapon',
            swType: sw.type,
            x: target.x,
            y: target.y,
          });
        }
      } else if (sw.type === 'paratroopers') {
        const target = this.pickHighValueEnemyBuilding(engine, player.id);
        if (target) {
          engine.executeCommand(player.id, {
            type: 'fire_superweapon',
            swType: 'paratroopers',
            x: Math.max(2, Math.min(engine.mapWidth - 3, target.x + (Math.random() - 0.5) * 6)),
            y: Math.max(2, Math.min(engine.mapHeight - 3, target.y + (Math.random() - 0.5) * 6)),
          });
        }
      } else if (sw.type === 'iron_curtain') {
        const armored = myUnits.filter((u) => UNITS[u.defId]?.category === 'vehicle' && !UNITS[u.defId]?.abilities.includes('harvester'));
        if (armored.length >= 3) {
          engine.executeCommand(player.id, {
            type: 'fire_superweapon',
            swType: 'iron_curtain',
            x: armored[0].x,
            y: armored[0].y,
          });
        }
      }
    }

    // 9. Capture nearby neutral Tech Oil Derricks with idle Engineers!
    const idleEngs = myUnits.filter((u) => UNITS[u.defId]?.abilities.includes('engineer') && !u.captureTargetId && u.path.length === 0);
    for (const eng of idleEngs) {
      const neutralOil = engine.buildings
        .filter((b) => b.ownerId === 'neutral' && BUILDINGS[b.defId]?.techType === 'oil_derrick')
        .sort((a, b) => Math.hypot(a.x - eng.x, a.y - eng.y) - Math.hypot(b.x - eng.x, b.y - eng.y))[0];
      if (neutralOil) {
        engine.executeCommand(player.id, { type: 'enter_target', unitIds: [eng.id], targetId: neutralOil.id });
      }
    }

    // 10. Base Defense response
    if (conYard && tick - brain.lastDefendTick > 40) {
      const intruder = engine.findNearestEnemy(player.id, conYard.x, conYard.y, 15);
      if (intruder) {
        const defenders = myUnits
          .filter((u) => {
            const d = UNITS[u.defId];
            return d && d.weapon && !d.abilities.includes('harvester') && !d.abilities.includes('deploy_mcv');
          })
          .map((u) => u.id);
        if (defenders.length > 0) {
          engine.executeCommand(player.id, {
            type: 'attack_move',
            unitIds: defenders,
            x: intruder.x,
            y: intruder.y,
          });
          brain.lastDefendTick = tick;
        }
      }
    }

    // 11. Coordinated Attack Waves!
    const attackCooldown = diff === 'easy' ? 750 : diff === 'medium' ? 460 : 300;
    const combatUnits = myUnits.filter((u) => {
      const d = UNITS[u.defId];
      return (
        d &&
        d.weapon &&
        !d.abilities.includes('harvester') &&
        !d.abilities.includes('deploy_mcv') &&
        !d.abilities.includes('engineer') &&
        !u.attackMoveTarget
      );
    });

    if (combatUnits.length >= brain.attackWaveSize && tick - brain.lastAttackTick >= attackCooldown) {
      const enemyTarget = this.pickAttackTarget(engine, player.id, conYard);
      if (enemyTarget) {
        // Undeploy any deployed soldiers in attack squad
        const toUndeploy = combatUnits.filter((u) => u.deployed).map((u) => u.id);
        if (toUndeploy.length > 0) {
          engine.executeCommand(player.id, { type: 'deploy', unitIds: toUndeploy });
        }
        engine.executeCommand(player.id, {
          type: 'attack_move',
          unitIds: combatUnits.map((u) => u.id),
          x: enemyTarget.x,
          y: enemyTarget.y,
        });
        brain.lastAttackTick = tick;
        brain.waveNumber++;
        brain.attackWaveSize = Math.min(22, brain.attackWaveSize + (diff === 'brutal' ? 2 : 1));
      }
    }
  }

  private pickNextStructure(
    engine: GameEngine,
    player: PlayerState,
    myBuildings: BuildingEntity[],
    ownedDefIds: Set<string>,
    ownedCamps: Set<any>
  ): string | null {
    const countOf = (id: string) => myBuildings.filter((b) => b.defId === id).length;
    const powerId = ownedCamps.has('china')
      ? 'power_china'
      : ownedCamps.has('allies')
      ? 'power_allied'
      : 'power_soviet';

    // Always fix low power first!
    if (player.powerProduced - player.powerConsumed < 60) {
      if (ownedDefIds.has('battle_lab') && (ownedCamps.has('soviets') || ownedCamps.has('china')) && countOf('nuclear_reactor') < 1 && player.credits >= 1000) {
        return 'nuclear_reactor';
      }
      return powerId;
    }

    if (countOf('refinery') < 1) return 'refinery';
    if (countOf('barracks') < 1) return 'barracks';
    if (countOf('warfactory') < 1 && engine.config.mode !== 'meatgrinder') return 'warfactory';
    if (countOf('refinery') < 2 && player.credits >= 2000) return 'refinery';

    // Radar / Airforce HQ
    const radarId = ownedCamps.has('china') || ownedCamps.has('allies') ? 'airforce_hq' : 'radar_soviet';
    if (!ownedDefIds.has('airforce_hq') && !ownedDefIds.has('radar_soviet')) return radarId;

    // Naval shipyard on island/naval maps
    if ((engine.mapDef.theme === 'island' || engine.config.mode === 'naval' || engine.mapDef.id === 'arctic_circle') && countOf('shipyard') < 1) {
      const conYard = myBuildings.find((b) => BUILDINGS[b.defId]?.isConYard);
      if (conYard && this.findPlacementSpot(engine, player.id, 'shipyard', conYard)) {
        return 'shipyard';
      }
    }

    if (countOf('service_depot') < 1 && player.credits > 1200) return 'service_depot';
    if (countOf('battle_lab') < 1 && player.credits > 2000) return 'battle_lab';

    // Late-game economy & second factory
    if (ownedDefIds.has('battle_lab')) {
      if ((ownedCamps.has('allies') || ownedCamps.has('china')) && countOf('ore_purifier') < 1 && player.credits > 2500) {
        return 'ore_purifier';
      }
      if ((ownedCamps.has('soviets') || ownedCamps.has('china')) && countOf('industrial_plant') < 1 && player.credits > 2500) {
        return 'industrial_plant';
      }
      if ((ownedCamps.has('soviets') || ownedCamps.has('china')) && countOf('cloning_vats') < 1 && player.credits > 2500) {
        return 'cloning_vats';
      }
      if (countOf('warfactory') < 2 && player.credits > 3000 && engine.config.mode !== 'meatgrinder') {
        return 'warfactory';
      }
    }

    return null;
  }

  private pickNextDefense(
    engine: GameEngine,
    player: PlayerState,
    myBuildings: BuildingEntity[],
    ownedDefIds: Set<string>,
    ownedCamps: Set<any>
  ): string | null {
    const countOf = (id: string) => myBuildings.filter((b) => b.defId === id).length;
    const defCount = myBuildings.filter((b) => BUILDINGS[b.defId]?.tab === 'defenses' && !BUILDINGS[b.defId]?.superweapon).length;
    const maxDef = player.aiDifficulty === 'easy' ? 4 : player.aiDifficulty === 'medium' ? 8 : 12;

    // Superweapons!
    if (engine.config.superweapons && ownedDefIds.has('battle_lab') && player.credits >= 4200) {
      if ((ownedCamps.has('soviets') || ownedCamps.has('china')) && countOf('nuke_silo') === 0) return 'nuke_silo';
      if ((ownedCamps.has('allies') || ownedCamps.has('china')) && countOf('weather_device') === 0) return 'weather_device';
      if ((ownedCamps.has('soviets') || ownedCamps.has('china')) && countOf('iron_curtain') === 0) return 'iron_curtain';
    }

    if (defCount >= maxDef) return null;

    const candidates: string[] = [];
    if (ownedCamps.has('china') || ownedCamps.has('allies')) {
      if (countOf('pillbox') < 2) candidates.push('pillbox');
      if (countOf('patriot') < 2) candidates.push('patriot');
      candidates.push('prism_tower');
      if (player.country === 'france' || player.country === 'china') candidates.push('grand_cannon');
    }
    if (ownedCamps.has('soviets') || ownedCamps.has('china')) {
      if (countOf('sentry_gun') < 2) candidates.push('sentry_gun');
      if (countOf('flak_cannon') < 2) candidates.push('flak_cannon');
      candidates.push('tesla_coil');
    }

    const valid = candidates.filter((id) => {
      const def = BUILDINGS[id];
      return (
        def &&
        canFactionBuildDef(def, ownedCamps, player.country, engine.config.superweapons, engine.config.mode) &&
        hasPrerequisites(def.prerequisites, ownedDefIds, ownedCamps)
      );
    });
    if (valid.length === 0) return null;
    return valid[Math.floor(Math.random() * valid.length)];
  }

  private pickInfantry(
    engine: GameEngine,
    player: PlayerState,
    ownedDefIds: Set<string>,
    ownedCamps: Set<any>
  ): string | null {
    // Occasional engineer if neutral oil derricks exist
    const hasNeutralOil = engine.buildings.some((b) => b.ownerId === 'neutral' && BUILDINGS[b.defId]?.techType === 'oil_derrick');
    if (hasNeutralOil && Math.random() < 0.25) {
      return ownedCamps.has('china') ? 'china_engineer' : 'engineer';
    }

    const pool: string[] = [];
    if (ownedCamps.has('china')) {
      pool.push('pla_soldier', 'pla_soldier', 'pla_soldier', 'rocketeer', 'flak_trooper', 'tesla_trooper', 'china_seal');
    }
    if (ownedCamps.has('allies')) {
      pool.push('gi', 'gi', 'rocketeer', 'dog', 'sniper', 'tanya', 'chrono_legionnaire');
    }
    if (ownedCamps.has('soviets')) {
      pool.push('conscript', 'conscript', 'flak_trooper', 'tesla_trooper', 'desolator', 'terrorist', 'yuri');
    }

    const valid = pool.filter((id) => {
      const def = UNITS[id];
      return (
        def &&
        canFactionBuildDef(def, ownedCamps, player.country, engine.config.superweapons, engine.config.mode) &&
        hasPrerequisites(def.prerequisites, ownedDefIds, ownedCamps)
      );
    });
    if (valid.length === 0) return null;
    return valid[Math.floor(Math.random() * valid.length)];
  }

  private pickVehicleOrNavalOrAir(
    engine: GameEngine,
    player: PlayerState,
    myUnits: UnitEntity[],
    ownedDefIds: Set<string>,
    ownedCamps: Set<any>,
    hasShipyard: boolean,
    hasAirpad: boolean
  ): string | null {
    // Ensure at least 2 harvesters
    const miners = myUnits.filter((u) => UNITS[u.defId]?.abilities.includes('harvester')).length;
    if (miners < 2 && ownedDefIds.has('warfactory')) {
      if (ownedCamps.has('china')) return 'miner_china';
      if (ownedCamps.has('allies')) return 'miner_chrono';
      return 'miner_war';
    }

    const pool: string[] = [];
    if (ownedCamps.has('china')) {
      pool.push('type99', 'type99', 'rhino', 'ifv', 'prism_tank', 'mirage_tank', 'apocalypse', 'apocalypse', 'v3_launcher');
      if (hasAirpad) pool.push('black_eagle', 'black_eagle');
      pool.push('kirov');
      if (hasShipyard) pool.push('destroyer', 'aegis', 'carrier', 'dreadnought');
    }
    if (ownedCamps.has('allies')) {
      pool.push('grizzly', 'grizzly', 'ifv', 'tank_destroyer', 'mirage_tank', 'prism_tank', 'prism_tank');
      if (hasAirpad) pool.push('harrier', 'black_eagle');
      if (hasShipyard) pool.push('destroyer', 'aegis', 'carrier');
    }
    if (ownedCamps.has('soviets')) {
      pool.push('rhino', 'rhino', 'flak_track', 'tesla_tank', 'demo_truck', 'v3_launcher', 'apocalypse', 'apocalypse', 'kirov');
      if (hasShipyard) pool.push('typhoon_sub', 'sea_scorpion', 'dreadnought');
    }

    const valid = pool.filter((id) => {
      const def = UNITS[id];
      return (
        def &&
        canFactionBuildDef(def, ownedCamps, player.country, engine.config.superweapons, engine.config.mode) &&
        hasPrerequisites(def.prerequisites, ownedDefIds, ownedCamps)
      );
    });
    if (valid.length === 0) return null;
    return valid[Math.floor(Math.random() * valid.length)];
  }

  private findPlacementSpot(
    engine: GameEngine,
    playerId: string,
    defId: string,
    anchor: BuildingEntity
  ): { x: number; y: number } | null {
    const def = BUILDINGS[defId];
    if (!def) return null;
    const maxR = def.waterOnly ? 16 : 9;
    // Spiral search outward around anchor
    for (let r = 2; r <= maxR; r++) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const ang = (attempt / 24) * Math.PI * 2 + r * 0.37;
        const tx = Math.round(anchor.tileX + Math.cos(ang) * r);
        const ty = Math.round(anchor.tileY + Math.sin(ang) * r);
        if (engine.canPlaceBuilding(playerId, defId, tx, ty)) {
          return { x: tx, y: ty };
        }
      }
    }
    return null;
  }

  private pickHighValueEnemyBuilding(engine: GameEngine, playerId: string): BuildingEntity | null {
    const enemies = engine.buildings.filter((b) => engine.isHostile(playerId, b.ownerId) && b.ownerId !== 'neutral');
    if (enemies.length === 0) return null;
    enemies.sort((a, b) => {
      const da = BUILDINGS[a.defId];
      const db = BUILDINGS[b.defId];
      const sa = (da?.superweapon ? 100 : 0) + (da?.isConYard ? 90 : 0) + (da?.isBattleLab ? 70 : 0) + (da?.isWarFactory ? 60 : 0) + (da?.isRefinery ? 50 : 0);
      const sb = (db?.superweapon ? 100 : 0) + (db?.isConYard ? 90 : 0) + (db?.isBattleLab ? 70 : 0) + (db?.isWarFactory ? 60 : 0) + (db?.isRefinery ? 50 : 0);
      return sb - sa;
    });
    return enemies[0];
  }

  private pickAttackTarget(engine: GameEngine, playerId: string, conYard?: BuildingEntity): { x: number; y: number } | null {
    const enemyBuildings = engine.buildings.filter((b) => engine.isHostile(playerId, b.ownerId) && b.ownerId !== 'neutral');
    if (enemyBuildings.length > 0) {
      if (conYard) {
        enemyBuildings.sort((a, b) => Math.hypot(a.x - conYard.x, a.y - conYard.y) - Math.hypot(b.x - conYard.x, b.y - conYard.y));
      }
      const target = enemyBuildings[Math.floor(Math.random() * Math.min(3, enemyBuildings.length))];
      return { x: target.x, y: target.y };
    }
    const enemyUnits = engine.units.filter((u) => engine.isHostile(playerId, u.ownerId));
    if (enemyUnits.length > 0) {
      return { x: enemyUnits[0].x, y: enemyUnits[0].y };
    }
    return null;
  }
}
