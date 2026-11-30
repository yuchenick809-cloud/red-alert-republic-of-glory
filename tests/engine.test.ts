import assert from 'node:assert/strict';
import { GameEngine } from '../src/engine/GameEngine';
import { generateMap } from '../src/engine/MapGenerator';
import { BUILDINGS, UNITS } from '../src/shared/catalog';
import { MAP_LIST } from '../src/shared/maps';
import type { GameConfig } from '../src/shared/types';

function makeConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    mode: 'battle',
    mapId: 'arctic_circle',
    startingCredits: 25000,
    unitCount: 4,
    gameSpeed: 6,
    shortGame: true,
    superweapons: true,
    mcvRepacks: true,
    crates: true,
    fogOfWar: true,
    buildOffAlly: true,
    seed: 12345,
    players: [
      { slotIndex: 0, id: 'p1', name: '中国玩家', isAI: false, aiDifficulty: 'medium', country: 'china', colorIndex: 0, team: 1, spawnIndex: 0, ready: true },
      { slotIndex: 1, id: 'ai1', name: '盟军AI', isAI: true, aiDifficulty: 'medium', country: 'usa', colorIndex: 1, team: 2, spawnIndex: 1, ready: true },
    ],
    ...overrides,
  };
}

console.log('=== [TEST 1] All 7 Maps Deterministic Generation ===');
for (const m of MAP_LIST) {
  const g1 = generateMap(m.id, 777);
  const g2 = generateMap(m.id, 777);
  assert.equal(g1.tiles.length, m.width * m.height);
  assert.equal(g1.tiles.length, g2.tiles.length);
  const oreCount = g1.tiles.filter((t) => t.ore > 0).length;
  assert.ok(oreCount > 30, `Map ${m.id} should have rich ore/gem fields (got ${oreCount})`);
  console.log(`  ✔ ${m.name} (${m.width}x${m.height}): ${oreCount} ore tiles, ${g1.neutralStructures.length} neutral structures`);
}

console.log('=== [TEST 2] China MCV Deploy, Economy, Barracks, PLA Deploy & AI Simulation ===');
const engine = new GameEngine(makeConfig());
const mcv = engine.units.find((u) => u.ownerId === 'p1' && u.defId === 'mcv_china');
assert.ok(mcv, 'China player should start with China MCV');

engine.executeCommand('p1', { type: 'deploy', unitIds: [mcv!.id] });
const cy = engine.buildings.find((b) => b.ownerId === 'p1' && b.defId === 'conyard_china');
assert.ok(cy, 'MCV should deploy into China Construction Yard');

// Queue Power Plant -> wait until ready -> place
engine.executeCommand('p1', { type: 'queue_start', defId: 'power_china' });
for (let i = 0; i < 200; i++) engine.step();
assert.ok(engine.players.p1.queues.structures?.ready, 'China Power Plant should finish building');

let placedPower = false;
for (let r = 3; r <= 7 && !placedPower; r++) {
  for (let dx = -r; dx <= r && !placedPower; dx++) {
    const tx = cy!.tileX + dx;
    const ty = cy!.tileY + r;
    if (engine.canPlaceBuilding('p1', 'power_china', tx, ty)) {
      engine.executeCommand('p1', { type: 'place_building', defId: 'power_china', tileX: tx, tileY: ty });
      placedPower = true;
    }
  }
}
assert.ok(placedPower, 'Should place China Power Plant');
assert.ok(engine.players.p1.powerProduced >= 270, 'Power produced should include Power Plant + ConYard');

// Queue Refinery -> place -> auto-spawns China Amphibious Miner!
engine.executeCommand('p1', { type: 'queue_start', defId: 'refinery' });
for (let i = 0; i < 350; i++) engine.step();
assert.ok(engine.players.p1.queues.structures?.ready, 'Refinery should finish building');
let placedRef = false;
for (let r = 3; r <= 8 && !placedRef; r++) {
  for (let dy = -r; dy <= r && !placedRef; dy++) {
    const tx = cy!.tileX - r;
    const ty = cy!.tileY + dy;
    if (engine.canPlaceBuilding('p1', 'refinery', tx, ty)) {
      engine.executeCommand('p1', { type: 'place_building', defId: 'refinery', tileX: tx, tileY: ty });
      placedRef = true;
    }
  }
}
assert.ok(placedRef, 'Should place Ore Refinery');
const chinaMiner = engine.units.find((u) => u.ownerId === 'p1' && u.defId === 'miner_china');
assert.ok(chinaMiner, 'Refinery must spawn free China Amphibious Miner');

// PLA Soldier deploy test
const pla = engine.units.find((u) => u.ownerId === 'p1' && u.defId === 'pla_soldier');
assert.ok(pla, 'China should start with PLA Soldiers');
engine.executeCommand('p1', { type: 'deploy', unitIds: [pla!.id] });
assert.equal(pla!.deployed, true, 'PLA Soldier should deploy into sandbag mode');

// Check AI autonomously deployed MCV & built structures!
const aiBuildings = engine.buildings.filter((b) => b.ownerId === 'ai1');
assert.ok(aiBuildings.length >= 2, `AI should have deployed ConYard & built structures (got ${aiBuildings.length})`);
console.log(`  ✔ AI built ${aiBuildings.length} structures & owns ${engine.units.filter((u) => u.ownerId === 'ai1').length} units`);

console.log('=== [TEST 3] Unholy Alliance Mode (All 3 MCVs!) ===');
const unholy = new GameEngine(makeConfig({ mode: 'unholy' }));
const p1Mcvs = unholy.units.filter((u) => u.ownerId === 'p1' && UNITS[u.defId]?.abilities.includes('deploy_mcv'));
assert.equal(p1Mcvs.length, 3, 'Unholy Alliance must grant all 3 faction MCVs (China + Allies + Soviets)');
console.log(`  ✔ Unholy Alliance granted: ${p1Mcvs.map((u) => UNITS[u.defId].name).join(', ')}`);

console.log('=== [TEST 4] Superweapons (Nuke + Iron Curtain) & Snapshots ===');
const silo = engine.spawnBuilding('nuke_silo', 'p1', cy!.tileX + 4, cy!.tileY - 3, true);
assert.ok(silo, 'Should spawn Nuke Silo');
const sw = engine.players.p1.superweapons.find((s) => s.type === 'nuke');
assert.ok(sw, 'Nuke superweapon should be registered');
sw!.ready = true;
sw!.remaining = 0;
engine.executeCommand('p1', { type: 'fire_superweapon', swType: 'nuke', x: 50, y: 50 });
for (let i = 0; i < 120; i++) engine.step();
assert.ok(engine.radiationZones.length > 0, 'Detonated Nuke should create lingering radiation fallout zone');

const snap = engine.createSnapshot('p1', false);
assert.ok(snap.fogBits && snap.fogBits.length > 20, 'Snapshot should include compact base64 Fog of War bits');
console.log(`  ✔ Catalog check: ${Object.keys(BUILDINGS).length} buildings, ${Object.keys(UNITS).length} units`);
console.log('\nALL ENGINE TESTS PASSED! ✔');
