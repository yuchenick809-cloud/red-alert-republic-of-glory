import type { MovementDomain, TileData } from '../shared/types';

const DIRS = [
  { dx: 1, dy: 0, cost: 1 },
  { dx: -1, dy: 0, cost: 1 },
  { dx: 0, dy: 1, cost: 1 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: 1, cost: 1.414 },
  { dx: -1, dy: 1, cost: 1.414 },
  { dx: 1, dy: -1, cost: 1.414 },
  { dx: -1, dy: -1, cost: 1.414 },
];

export function isTilePassable(
  tiles: TileData[],
  width: number,
  height: number,
  tx: number,
  ty: number,
  domain: MovementDomain,
  ignoreBuildingId: number | null = null
): boolean {
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
  if (domain === 'air') return true;

  const t = tiles[ty * width + tx];
  if (t.buildingId !== null && t.buildingId !== ignoreBuildingId) return false;
  if (t.terrain === 'cliff') return false;

  const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
  const isBrokenBridge = t.terrain === 'bridge' && t.bridgeIntact === false;

  if (domain === 'land') {
    return !isWater && !isBrokenBridge;
  }
  if (domain === 'water') {
    return isWater || isBrokenBridge || t.terrain === 'bridge';
  }
  if (domain === 'amphibious') {
    return true;
  }
  return false;
}

class MinHeap {
  private items: Array<{ idx: number; f: number }> = [];
  get length() {
    return this.items.length;
  }
  push(idx: number, f: number) {
    const items = this.items;
    items.push({ idx, f });
    let i = items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (items[p].f <= items[i].f) break;
      const tmp = items[p];
      items[p] = items[i];
      items[i] = tmp;
      i = p;
    }
  }
  pop(): number {
    const items = this.items;
    const top = items[0].idx;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      const n = items.length;
      while (true) {
        let smallest = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && items[l].f < items[smallest].f) smallest = l;
        if (r < n && items[r].f < items[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = items[i];
        items[i] = items[smallest];
        items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

export function findPath(
  tiles: TileData[],
  width: number,
  height: number,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  domain: MovementDomain,
  ignoreBuildingId: number | null = null,
  maxNodes = 900
): Array<{ x: number; y: number }> {
  const sx = Math.max(0, Math.min(width - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(startY)));
  let gx = Math.max(0, Math.min(width - 1, Math.floor(goalX)));
  let gy = Math.max(0, Math.min(height - 1, Math.floor(goalY)));

  if (domain === 'air') {
    return [{ x: goalX, y: goalY }];
  }

  // If goal tile isn't passable, snap to nearest passable tile within radius 4
  if (!isTilePassable(tiles, width, height, gx, gy, domain, ignoreBuildingId)) {
    let bestD = Infinity;
    let found = false;
    for (let r = 1; r <= 4 && !found; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (isTilePassable(tiles, width, height, nx, ny, domain, ignoreBuildingId)) {
            const d = Math.hypot(nx - startX, ny - startY);
            if (d < bestD) {
              bestD = d;
              gx = nx;
              gy = ny;
              found = true;
            }
          }
        }
      }
    }
    if (!found) return [];
  }

  if (sx === gx && sy === gy) {
    return [{ x: gx + 0.5, y: gy + 0.5 }];
  }

  const size = width * height;
  const gScore = new Float32Array(size);
  gScore.fill(1e9);
  const cameFrom = new Int32Array(size);
  cameFrom.fill(-1);
  const closed = new Uint8Array(size);

  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;
  gScore[startIdx] = 0;

  const open = new MinHeap();
  open.push(startIdx, Math.hypot(gx - sx, gy - sy));

  let closestIdx = startIdx;
  let closestDist = Math.hypot(gx - sx, gy - sy);
  let expanded = 0;

  while (open.length > 0 && expanded < maxNodes) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;

    if (cur === goalIdx) {
      closestIdx = cur;
      break;
    }

    const cx = cur % width;
    const cy = (cur / width) | 0;
    const hCur = Math.hypot(gx - cx, gy - cy);
    if (hCur < closestDist) {
      closestDist = hCur;
      closestIdx = cur;
    }

    for (let i = 0; i < DIRS.length; i++) {
      const dir = DIRS[i];
      const nx = cx + dir.dx;
      const ny = cy + dir.dy;
      if (!isTilePassable(tiles, width, height, nx, ny, domain, ignoreBuildingId)) continue;
      // Prevent corner cutting across blocked orthogonals
      if (dir.dx !== 0 && dir.dy !== 0) {
        if (
          !isTilePassable(tiles, width, height, cx + dir.dx, cy, domain, ignoreBuildingId) ||
          !isTilePassable(tiles, width, height, cx, cy + dir.dy, domain, ignoreBuildingId)
        ) {
          continue;
        }
      }

      const nIdx = ny * width + nx;
      if (closed[nIdx]) continue;

      const tentative = gScore[cur] + dir.cost;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentative;
        const h = Math.hypot(gx - nx, gy - ny) * 1.05;
        open.push(nIdx, tentative + h);
      }
    }
  }

  // Reconstruct path
  const raw: Array<{ x: number; y: number }> = [];
  let cur = closestIdx;
  while (cur !== -1 && cur !== startIdx) {
    raw.push({ x: (cur % width) + 0.5, y: ((cur / width) | 0) + 0.5 });
    cur = cameFrom[cur];
  }
  raw.reverse();

  // Light path thinning to remove colinear intermediate waypoints
  if (raw.length <= 2) return raw;
  const thinned: Array<{ x: number; y: number }> = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const prev = raw[i - 1];
    const curr = raw[i];
    const next = raw[i + 1];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    if (dx1 !== dx2 || dy1 !== dy2) {
      thinned.push(curr);
    }
  }
  thinned.push(raw[raw.length - 1]);
  return thinned;
}
