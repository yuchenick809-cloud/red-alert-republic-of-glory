import { MAPS } from '../shared/maps';
import type { MapDef, TerrainType, TileData } from '../shared/types';

export interface GeneratedNeutralStructure {
  defId: string;
  tileX: number;
  tileY: number;
}

export interface GeneratedMap {
  def: MapDef;
  width: number;
  height: number;
  tiles: TileData[];
  neutralStructures: GeneratedNeutralStructure[];
}

export class SeededRNG {
  private s: number;
  constructor(seed: number) {
    this.s = (seed >>> 0) || 123456789;
  }
  next(): number {
    this.s = (this.s * 1664525 + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }
}

export function generateMap(mapId: string, seed = 42): GeneratedMap {
  const def = MAPS[mapId] ?? MAPS.arctic_circle;
  const { width, height } = def;
  const rng = new SeededRNG(seed ^ hashStr(mapId));

  const baseTerrain: TerrainType =
    def.theme === 'snow'
      ? 'snow'
      : def.theme === 'desert'
      ? 'sand'
      : def.theme === 'urban'
      ? 'urban'
      : 'grass';

  const tiles: TileData[] = new Array(width * height);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = {
      terrain: baseTerrain,
      elevation: 1,
      ore: 0,
      isGem: false,
      buildingId: null,
      tree: false,
    };
  }

  const neutralStructures: GeneratedNeutralStructure[] = [];

  const idx = (x: number, y: number) => y * width + x;
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;

  const setTerrain = (x: number, y: number, terrain: TerrainType, elevation = 1) => {
    if (!inBounds(x, y)) return;
    const t = tiles[idx(x, y)];
    t.terrain = terrain;
    t.elevation = elevation;
    if (terrain === 'water' || terrain === 'deep_water' || terrain === 'cliff' || terrain === 'road' || terrain === 'bridge') {
      t.tree = false;
      t.ore = 0;
    }
    if (terrain === 'bridge') {
      t.bridgeHp = 600;
      t.bridgeIntact = true;
    }
  };

  const paintCircle = (
    cx: number,
    cy: number,
    r: number,
    terrain: TerrainType,
    elevation = 1,
    jitter = 0.8
  ) => {
    const rCeil = Math.ceil(r + jitter + 1);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (!inBounds(x, y)) continue;
        const dist = Math.hypot(dx, dy);
        const noise = Math.sin(x * 0.45 + seed) * Math.cos(y * 0.45 - seed) * jitter;
        if (dist + noise <= r) {
          setTerrain(x, y, terrain, elevation);
        }
      }
    }
  };

  const paintOrePatch = (cx: number, cy: number, radius: number, isGem: boolean, placeDrill = true) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (!inBounds(x, y)) continue;
        const d = Math.hypot(dx, dy);
        const t = tiles[idx(x, y)];
        if (
          d <= radius + (rng.next() - 0.5) * 0.9 &&
          t.terrain !== 'water' &&
          t.terrain !== 'deep_water' &&
          t.terrain !== 'cliff' &&
          t.terrain !== 'bridge'
        ) {
          t.ore = Math.max(t.ore, Math.round(80 + rng.next() * 20));
          t.isGem = isGem;
          t.tree = false;
        }
      }
    }
    if (placeDrill && inBounds(Math.round(cx), Math.round(cy))) {
      neutralStructures.push({ defId: 'ore_drill', tileX: Math.round(cx), tileY: Math.round(cy) });
    }
  };

  const paintBridge = (x1: number, y1: number, x2: number, y2: number, halfWidth = 1) => {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      const cx = Math.round(x1 + (x2 - x1) * t);
      const cy = Math.round(y1 + (y2 - y1) * t);
      for (let ox = -halfWidth; ox <= halfWidth; ox++) {
        for (let oy = -halfWidth; oy <= halfWidth; oy++) {
          const nx = cx + ox;
          const ny = cy + oy;
          if (!inBounds(nx, ny)) continue;
          const tile = tiles[idx(nx, ny)];
          if (tile.terrain === 'water' || tile.terrain === 'deep_water' || tile.terrain === 'shore') {
            setTerrain(nx, ny, 'bridge', 1);
          }
        }
      }
    }
  };

  const paintRoad = (x1: number, y1: number, x2: number, y2: number, halfWidth = 1) => {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      const cx = Math.round(x1 + (x2 - x1) * t);
      const cy = Math.round(y1 + (y2 - y1) * t);
      for (let ox = -halfWidth; ox <= halfWidth; ox++) {
        for (let oy = -halfWidth; oy <= halfWidth; oy++) {
          const nx = cx + ox;
          const ny = cy + oy;
          if (!inBounds(nx, ny)) continue;
          const tile = tiles[idx(nx, ny)];
          if (tile.terrain !== 'water' && tile.terrain !== 'deep_water' && tile.terrain !== 'bridge' && tile.terrain !== 'cliff') {
            setTerrain(nx, ny, 'road', 1);
          }
        }
      }
    }
  };

  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  // ============================================================
  // MAP-SPECIFIC CLASSIC LAYOUTS
  // ============================================================
  if (mapId === 'arctic_circle') {
    // 冰天雪地: Outer snowy ring continent, wide circular ocean channel, rich central gem island + 4 bridges!
    paintCircle(cx, cy, 25, 'deep_water', 0, 1.4);
    paintCircle(cx, cy, 13, 'snow', 1, 1.1);
    // 4 ice/concrete bridges linking ring to central gem island
    paintBridge(cx, cy - 27, cx, cy - 11, 1);
    paintBridge(cx, cy + 11, cx, cy + 27, 1);
    paintBridge(cx - 27, cy, cx - 11, cy, 1);
    paintBridge(cx + 11, cy, cx + 27, cy, 1);
    // Rich central gem island
    paintOrePatch(cx, cy, 6, true, true);
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: cx - 7, tileY: cy - 7 },
      { defId: 'tech_oil_derrick', tileX: cx + 6, tileY: cy + 6 },
      { defId: 'tech_airport', tileX: cx - 1, tileY: cy - 9 },
      { defId: 'tech_hospital', tileX: cx - 1, tileY: cy + 8 }
    );
    // Outer ring oil derricks & frozen cliffs
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: 8, tileY: 28 },
      { defId: 'tech_oil_derrick', tileX: width - 10, tileY: height - 30 },
      { defId: 'tech_oil_derrick', tileX: width - 10, tileY: 28 },
      { defId: 'tech_oil_derrick', tileX: 8, tileY: height - 30 }
    );
  } else if (mapId === 'country_swing') {
    // 乡村乐: Temperate green meadow, diagonal rivers/ponds at corners, central town + 4 oil derricks
    paintRoad(12, cy, width - 12, cy, 1);
    paintRoad(cx, 12, cx, height - 12, 1);
    // Central garrisonable town
    neutralStructures.push(
      { defId: 'civilian_building', tileX: cx - 5, tileY: cy - 5 },
      { defId: 'civilian_building', tileX: cx + 4, tileY: cy - 5 },
      { defId: 'civilian_building', tileX: cx - 5, tileY: cy + 4 },
      { defId: 'civilian_building', tileX: cx + 4, tileY: cy + 4 },
      { defId: 'tech_oil_derrick', tileX: cx - 10, tileY: cy - 1 },
      { defId: 'tech_oil_derrick', tileX: cx + 9, tileY: cy - 1 },
      { defId: 'tech_oil_derrick', tileX: cx - 1, tileY: cy - 10 },
      { defId: 'tech_oil_derrick', tileX: cx - 1, tileY: cy + 9 },
      { defId: 'tech_hospital', tileX: cx - 1, tileY: cy - 1 }
    );
    // Diagonal rich ore/gem bands
    paintOrePatch(cx - 12, cy - 12, 4, true, true);
    paintOrePatch(cx + 12, cy + 12, 4, true, true);
    paintOrePatch(cx + 12, cy - 12, 4, false, true);
    paintOrePatch(cx - 12, cy + 12, 4, false, true);
    // Decorative fishing ponds
    paintCircle(cx, 6, 4, 'water', 0, 0.5);
    paintCircle(cx, height - 7, 4, 'water', 0, 0.5);
  } else if (mapId === 'island_war') {
    // 海岛战争: Ocean covers the entire map, spawn islands + central treasure archipelago
    for (let i = 0; i < tiles.length; i++) {
      tiles[i].terrain = 'deep_water';
      tiles[i].elevation = 0;
    }
    // Spawn islands
    for (const sp of def.spawns) {
      paintCircle(sp.x, sp.y, 11.5, 'grass', 1, 1.3);
      // Put a rich gold patch on each island slightly offset from center
      const ox = sp.x < cx ? sp.x + 5 : sp.x - 5;
      const oy = sp.y < cy ? sp.y + 4 : sp.y - 4;
      paintOrePatch(ox, oy, 3, false, true);
    }
    // Central treasure island
    paintCircle(cx, cy, 13, 'sand', 1, 1.5);
    paintCircle(cx, cy, 9.5, 'grass', 1, 1.0);
    paintOrePatch(cx, cy, 5, true, true);
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: cx - 6, tileY: cy - 6 },
      { defId: 'tech_oil_derrick', tileX: cx + 5, tileY: cy + 5 },
      { defId: 'tech_airport', tileX: cx + 4, tileY: cy - 6 },
      { defId: 'civilian_building', tileX: cx - 6, tileY: cy + 4 }
    );
    // Two mid-flank oil islets
    paintCircle(14, cy, 5.5, 'sand', 1, 0.8);
    paintCircle(width - 15, cy, 5.5, 'sand', 1, 0.8);
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: 13, tileY: cy - 1 },
      { defId: 'tech_oil_derrick', tileX: width - 16, tileY: cy - 1 }
    );
  } else if (mapId === 'egypt_oasis') {
    // 埃及之旅: Desert with winding Nile river diagonally + lush central oasis + 3 bridges
    for (let y = 0; y < height; y++) {
      const riverX = Math.round(cx + Math.sin(y * 0.09) * 8);
      for (let dx = -4; dx <= 4; dx++) {
        setTerrain(riverX + dx, y, Math.abs(dx) <= 2 ? 'deep_water' : 'water', 0);
      }
    }
    paintCircle(cx, cy, 10, 'grass', 1, 1.0);
    paintCircle(cx, cy, 4.5, 'water', 0, 0.6);
    paintBridge(cx - 10, 14, cx + 10, 14, 1);
    paintBridge(cx - 10, height - 15, cx + 10, height - 15, 1);
    paintBridge(cx - 12, cy, cx + 12, cy, 1);
    // Desert rocky ridges
    paintCircle(24, 22, 4, 'cliff', 2, 0.8);
    paintCircle(width - 25, height - 23, 4, 'cliff', 2, 0.8);
    paintOrePatch(cx - 14, cy - 14, 4, true, true);
    paintOrePatch(cx + 14, cy + 14, 4, true, true);
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: cx - 10, tileY: 19 },
      { defId: 'tech_oil_derrick', tileX: cx + 9, tileY: height - 22 },
      { defId: 'civilian_building', tileX: cx - 7, tileY: cy - 7 },
      { defId: 'civilian_building', tileX: cx + 6, tileY: cy + 6 }
    );
  } else if (mapId === 'urban_rush') {
    // 都市攻防: City road blocks, central river canal with 4 bridges, dense garrisonable buildings!
    for (let x = 0; x < width; x++) {
      for (let dy = -3; dy <= 3; dy++) {
        setTerrain(x, cy + dy, Math.abs(dy) <= 1 ? 'deep_water' : 'water', 0);
      }
    }
    // 4 major urban bridges
    paintBridge(14, cy - 4, 14, cy + 4, 1);
    paintBridge(cx - 10, cy - 4, cx - 10, cy + 4, 1);
    paintBridge(cx + 10, cy - 4, cx + 10, cy + 4, 1);
    paintBridge(width - 15, cy - 4, width - 15, cy + 4, 1);
    // City street grid
    paintRoad(14, 8, 14, height - 8, 1);
    paintRoad(width - 15, 8, width - 15, height - 8, 1);
    paintRoad(cx - 10, 8, cx - 10, height - 8, 1);
    paintRoad(cx + 10, 8, cx + 10, height - 8, 1);
    paintRoad(8, 22, width - 8, 22, 1);
    paintRoad(8, height - 23, width - 8, height - 23, 1);
    // Lots of garrisonable city buildings!
    const citySpots = [
      [cx - 5, cy - 9], [cx + 4, cy - 9], [cx - 5, cy + 7], [cx + 4, cy + 7],
      [20, cy - 9], [width - 23, cy - 9], [20, cy + 7], [width - 23, cy + 7],
      [cx - 2, 15], [cx - 2, height - 18],
    ];
    for (const [bx, by] of citySpots) {
      neutralStructures.push({ defId: 'civilian_building', tileX: bx, tileY: by });
    }
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: cx - 1, tileY: 25 },
      { defId: 'tech_oil_derrick', tileX: cx - 1, tileY: height - 28 },
      { defId: 'tech_hospital', tileX: 25, tileY: 25 },
      { defId: 'tech_airport', tileX: width - 29, tileY: height - 28 }
    );
    paintOrePatch(cx, 11, 4, true, true);
    paintOrePatch(cx, height - 12, 4, true, true);
  } else if (mapId === 'shallow_grave') {
    // 浅滩八人混战: Giant 8-player arena with huge central gem field & 4 strategic lakes
    paintCircle(cx - 18, cy - 18, 6.5, 'water', 0, 1.0);
    paintCircle(cx + 18, cy + 18, 6.5, 'water', 0, 1.0);
    paintCircle(cx + 18, cy - 18, 6.5, 'water', 0, 1.0);
    paintCircle(cx - 18, cy + 18, 6.5, 'water', 0, 1.0);
    paintOrePatch(cx, cy, 7, true, true);
    paintOrePatch(cx - 12, cy, 4, false, true);
    paintOrePatch(cx + 12, cy, 4, false, true);
    paintOrePatch(cx, cy - 12, 4, false, true);
    paintOrePatch(cx, cy + 12, 4, false, true);
    neutralStructures.push(
      { defId: 'tech_oil_derrick', tileX: cx - 9, tileY: cy - 9 },
      { defId: 'tech_oil_derrick', tileX: cx + 8, tileY: cy + 8 },
      { defId: 'tech_oil_derrick', tileX: cx + 8, tileY: cy - 9 },
      { defId: 'tech_oil_derrick', tileX: cx - 9, tileY: cy + 8 },
      { defId: 'civilian_building', tileX: cx - 1, tileY: cy - 17 },
      { defId: 'civilian_building', tileX: cx - 1, tileY: cy + 16 }
    );
  } else if (mapId === 'strait_clash') {
    // 海峡风云: West Coast vs East Coast separated by wide navigable sea strait + central fortress island!
    for (let y = 0; y < height; y++) {
      for (let x = cx - 14; x <= cx + 14; x++) {
        const dist = Math.abs(x - cx) + Math.sin(y * 0.1) * 2.2;
        if (dist < 12) {
          setTerrain(x, y, dist < 9 ? 'deep_water' : 'water', 0);
        }
      }
    }
    // Central fortress island
    paintCircle(cx, cy, 10, 'grass', 1, 1.1);
    paintOrePatch(cx, cy, 4, true, true);
    // Twin bridges across the strait via central island
    paintBridge(cx - 16, cy, cx - 8, cy, 1);
    paintBridge(cx + 8, cy, cx + 16, cy, 1);
    // Coastal harbors & oil derricks
    neutralStructures.push(
      { defId: 'tech_airport', tileX: cx - 1, tileY: cy - 7 },
      { defId: 'civilian_building', tileX: cx - 5, tileY: cy + 3 },
      { defId: 'civilian_building', tileX: cx + 4, tileY: cy + 3 },
      { defId: 'tech_oil_derrick', tileX: 16, tileY: cy - 1 },
      { defId: 'tech_oil_derrick', tileX: width - 19, tileY: cy - 1 },
      { defId: 'tech_hospital', tileX: 22, tileY: 12 },
      { defId: 'tech_hospital', tileX: width - 25, tileY: height - 15 }
    );
  }

  // Ensure every spawn point has clean buildable flat ground + nearby starting gold ore!
  for (const sp of def.spawns) {
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const x = sp.x + dx;
        const y = sp.y + dy;
        if (!inBounds(x, y)) continue;
        const d = Math.hypot(dx, dy);
        const t = tiles[idx(x, y)];
        if (d <= 5.5) {
          if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'cliff') {
            t.terrain = baseTerrain;
            t.elevation = 1;
          }
          t.tree = false;
          t.ore = 0;
        }
      }
    }
    // Place guaranteed starting ore patch ~7 tiles toward map center (or along coast for island)
    const dirX = Math.sign(cx - sp.x) || 1;
    const dirY = Math.sign(cy - sp.y) || 1;
    const oreX = Math.max(4, Math.min(width - 5, sp.x + dirX * 7));
    const oreY = Math.max(4, Math.min(height - 5, sp.y + (mapId === 'island_war' ? 0 : dirY * 5)));
    if (mapId !== 'island_war') {
      paintOrePatch(oreX, oreY, 3, false, true);
    }
  }

  // Generate shorelines around water tiles for crisp visuals & naval shipyard placement
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const t = tiles[idx(x, y)];
      if (t.terrain === 'deep_water') {
        let touchesLand = false;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nt = tiles[idx(x + ox, y + oy)].terrain;
            if (nt !== 'water' && nt !== 'deep_water' && nt !== 'bridge') {
              touchesLand = true;
            }
          }
        }
        if (touchesLand) t.terrain = 'water';
      }
    }
  }

  // Scatter decorative trees (and Mirage Tank camouflage cover!)
  const treeDensity =
    def.theme === 'temperate' ? 0.055 : def.theme === 'snow' ? 0.04 : def.theme === 'island' ? 0.045 : def.theme === 'urban' ? 0.015 : 0.01;
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const t = tiles[idx(x, y)];
      if (
        (t.terrain === 'grass' || t.terrain === 'snow' || t.terrain === 'sand') &&
        t.ore === 0 &&
        rng.next() < treeDensity
      ) {
        // Keep spawns & neutral structures clear
        const nearSpawn = def.spawns.some((s) => Math.hypot(s.x - x, s.y - y) < 8);
        const nearStruct = neutralStructures.some((s) => Math.hypot(s.tileX - x, s.tileY - y) < 4);
        if (!nearSpawn && !nearStruct) {
          t.tree = true;
        }
      }
    }
  }

  return { def, width, height, tiles, neutralStructures };
}

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
