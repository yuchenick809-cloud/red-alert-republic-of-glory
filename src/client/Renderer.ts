import { BUILDINGS, UNITS } from '../shared/catalog';
import { HALF_TILE_H, HALF_TILE_W } from '../shared/constants';
import type {
  BuildingEntity,
  CrateEntity,
  MapDef,
  ProjectileEntity,
  StateSnapshot,
  SuperweaponType,
  TileData,
  UnitEntity,
  VisualEffect,
} from '../shared/types';
import { drawBuilding, drawIsoBox, drawTree, drawUnit } from './SpriteRenderer';

export interface CameraState {
  x: number; // World screen-space center X (in iso pixels)
  y: number; // World screen-space center Y (in iso pixels)
  zoom: number;
}

export interface PlacementPreview {
  defId: string;
  tileX: number;
  tileY: number;
  valid: boolean;
}

export interface DragBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export class IsometricRenderer {
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  public camera: CameraState = { x: 0, y: 0, zoom: 1.0 };
  public mapWidth = 0;
  public mapHeight = 0;
  public mapDef: MapDef | null = null;
  public tiles: TileData[] = [];
  public fogExplored: Uint8Array | null = null;
  public fogVisible: Uint8Array | null = null;

  public dragBox: DragBox | null = null;
  public placementPreview: PlacementPreview | null = null;
  public superweaponAim: { type: SuperweaponType; stage: 1 | 2; x1?: number; y1?: number; hoverX: number; hoverY: number } | null = null;
  public hoverTile: { x: number; y: number } | null = null;

  // Screen shake for nukes & heavy blasts
  private shakeTime = 0;
  private shakeIntensity = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D context');
    this.ctx = ctx;
  }

  public setMap(mapDef: MapDef, tiles: TileData[]): void {
    this.mapDef = mapDef;
    this.mapWidth = mapDef.width;
    this.mapHeight = mapDef.height;
    this.tiles = tiles;
  }

  public centerOnTile(tx: number, ty: number): void {
    const p = this.tileToWorld(tx, ty);
    this.camera.x = p.x;
    this.camera.y = p.y;
  }

  public triggerShake(intensity: number, duration = 0.45): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public tileToWorld(tx: number, ty: number): { x: number; y: number } {
    return {
      x: (tx - ty) * HALF_TILE_W,
      y: (tx + ty) * HALF_TILE_H,
    };
  }

  public worldToTile(wx: number, wy: number): { x: number; y: number } {
    const tx = (wx / HALF_TILE_W + wy / HALF_TILE_H) / 2;
    const ty = (wy / HALF_TILE_H - wx / HALF_TILE_W) / 2;
    return { x: tx, y: ty };
  }

  public screenToTile(sx: number, sy: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const cx = sx - rect.left - rect.width / 2;
    const cy = sy - rect.top - rect.height / 2;
    const wx = this.camera.x + cx / this.camera.zoom;
    const wy = this.camera.y + cy / this.camera.zoom;
    return this.worldToTile(wx, wy);
  }

  public tileToScreen(tx: number, ty: number): { x: number; y: number } {
    const w = this.tileToWorld(tx, ty);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (w.x - this.camera.x) * this.camera.zoom + rect.width / 2,
      y: (w.y - this.camera.y) * this.camera.zoom + rect.height / 2,
    };
  }

  public clampCamera(): void {
    if (!this.mapDef) return;
    const minX = -this.mapHeight * HALF_TILE_W;
    const maxX = this.mapWidth * HALF_TILE_W;
    const minY = 0;
    const maxY = (this.mapWidth + this.mapHeight) * HALF_TILE_H;
    this.camera.x = Math.max(minX, Math.min(maxX, this.camera.x));
    this.camera.y = Math.max(minY, Math.min(maxY, this.camera.y));
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(
    snapshot: StateSnapshot,
    localPlayerId: string,
    selectedUnitIds: Set<number>,
    selectedBuildingId: number | null,
    fogEnabled: boolean,
    dt: number
  ): void {
    if (!this.mapDef || this.tiles.length === 0) return;
    this.resize();
    const ctx = this.ctx;
    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width;
    const viewH = rect.height;
    const timeSec = snapshot.timeSec;

    // Update shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const s = this.shakeIntensity * (this.shakeTime / 0.45);
      shakeX = (Math.random() - 0.5) * s * 2;
      shakeY = (Math.random() - 0.5) * s * 2;
    }

    // Background deep void
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // Compute visible tile bounds using 4 viewport corners
    const halfW = viewW / 2 / this.camera.zoom + 120;
    const halfH = viewH / 2 / this.camera.zoom + 120;
    const corners = [
      this.worldToTile(this.camera.x - halfW, this.camera.y - halfH),
      this.worldToTile(this.camera.x + halfW, this.camera.y - halfH),
      this.worldToTile(this.camera.x - halfW, this.camera.y + halfH),
      this.worldToTile(this.camera.x + halfW, this.camera.y + halfH),
    ];
    const minTx = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - 2);
    const maxTx = Math.min(this.mapWidth - 1, Math.ceil(Math.max(...corners.map((c) => c.x))) + 2);
    const minTy = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - 2);
    const maxTy = Math.min(this.mapHeight - 1, Math.ceil(Math.max(...corners.map((c) => c.y))) + 2);

    const localPlayer = snapshot.players[localPlayerId];
    const showAll = !fogEnabled || Boolean(localPlayer?.spySatelliteActive) || Boolean(localPlayer?.shroudRevealed);

    // ============================================================
    // 1. TERRAIN LAYER + ORE + SCORCH + BRIDGES
    // ============================================================
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const idx = ty * this.mapWidth + tx;
        const explored = showAll || !this.fogExplored || this.fogExplored[idx] === 1;
        if (!explored) continue;

        const tile = this.tiles[idx];
        const p = this.tileToWorld(tx + 0.5, ty + 0.5);
        this.drawTile(ctx, tile, tx, ty, p.x, p.y, timeSec);
      }
    }

    // ============================================================
    // 2. RADIATION ZONES (Glowing green nuclear/desolator ground!)
    // ============================================================
    for (const rz of snapshot.radiationZones) {
      const p = this.tileToWorld(rz.x, rz.y);
      const alpha = Math.min(0.55, (rz.ttl / rz.maxTtl) * 0.65);
      const radX = rz.radius * HALF_TILE_W * 1.1;
      const radY = rz.radius * HALF_TILE_H * 1.1;
      const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, radX);
      grad.addColorStop(0, `rgba(118,255,3,${alpha})`);
      grad.addColorStop(0.65, `rgba(76,175,80,${alpha * 0.6})`);
      grad.addColorStop(1, 'rgba(76,175,80,0)');
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, radY / radX);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, radX, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ============================================================
    // 3. CRATES
    // ============================================================
    for (const c of snapshot.crates) {
      if (!this.isTileVisible(Math.floor(c.x), Math.floor(c.y), showAll)) continue;
      const p = this.tileToWorld(c.x, c.y);
      this.drawCrate(ctx, c, p.x, p.y, timeSec);
    }

    // ============================================================
    // 4. DEPTH-SORTED TREES, BUILDINGS, & GROUND/NAVAL UNITS
    // ============================================================
    type DrawItem = { depth: number; draw: () => void };
    const drawList: DrawItem[] = [];

    // Trees
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const idx = ty * this.mapWidth + tx;
        const tile = this.tiles[idx];
        if (!tile.tree) continue;
        if (!showAll && this.fogExplored && this.fogExplored[idx] === 0) continue;
        const p = this.tileToWorld(tx + 0.5, ty + 0.5);
        drawList.push({
          depth: tx + ty,
          draw: () => drawTree(ctx, p.x, p.y, this.mapDef!.theme, timeSec, tx * 31 + ty * 17),
        });
      }
    }

    // Buildings
    for (const b of snapshot.buildings) {
      if (b.x < minTx - 3 || b.x > maxTx + 3 || b.y < minTy - 3 || b.y > maxTy + 3) continue;
      if (!this.isTileExplored(Math.floor(b.x), Math.floor(b.y), showAll)) continue;
      const p = this.tileToWorld(b.x, b.y);
      const owner = snapshot.players[b.garrisonOwnerId ?? b.ownerId];
      const color = owner ? owner.color : '#9e9e9e';
      const isSel = selectedBuildingId === b.id;
      drawList.push({
        depth: b.x + b.y + 0.2,
        draw: () => {
          drawBuilding(ctx, b, p.x, p.y, color, timeSec, isSel);
          // Rally point line if selected!
          if (isSel && b.rallyX !== undefined && b.rallyY !== undefined) {
            const rp = this.tileToWorld(b.rallyX, b.rallyY);
            ctx.strokeStyle = '#ffd54f';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - 10);
            ctx.lineTo(rp.x, rp.y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffd54f';
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      });
    }

    // Ground & Naval Units (Aircraft rendered on top layer!)
    const airUnits: UnitEntity[] = [];
    for (const u of snapshot.units) {
      if (u.x < minTx - 2 || u.x > maxTx + 2 || u.y < minTy - 2 || u.y > maxTy + 2) continue;
      const isViewerAlly =
        u.ownerId === localPlayerId ||
        (localPlayer && snapshot.players[u.ownerId]?.team > 0 && snapshot.players[u.ownerId]?.team === localPlayer.team);
      if (!isViewerAlly && !this.isTileVisible(Math.floor(u.x), Math.floor(u.y), showAll)) continue;

      if (u.isAirborne) {
        airUnits.push(u);
        continue;
      }

      const p = this.tileToWorld(u.x, u.y);
      const owner = snapshot.players[u.ownerId];
      // Spy disguise: appears in viewer's color to enemies!
      const color = u.disguisedAs && u.disguisedAs !== 'tree' && !isViewerAlly && localPlayer ? localPlayer.color : owner?.color ?? '#ccc';
      drawList.push({
        depth: u.x + u.y + 0.05,
        draw: () => drawUnit(ctx, u, p.x, p.y, color, timeSec, selectedUnitIds.has(u.id), Boolean(isViewerAlly), this.mapDef!.theme),
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);
    for (const item of drawList) item.draw();

    // ============================================================
    // 5. AIRCRAFT LAYER
    // ============================================================
    for (const u of airUnits) {
      const p = this.tileToWorld(u.x, u.y);
      const owner = snapshot.players[u.ownerId];
      const isViewerAlly = u.ownerId === localPlayerId || (localPlayer && owner?.team > 0 && owner?.team === localPlayer.team);
      drawUnit(ctx, u, p.x, p.y, owner?.color ?? '#ccc', timeSec, selectedUnitIds.has(u.id), Boolean(isViewerAlly), this.mapDef!.theme);
    }

    // ============================================================
    // 6. PROJECTILES & VISUAL EFFECTS (Prism, Tesla, Nuke, Lightning!)
    // ============================================================
    for (const proj of snapshot.projectiles) {
      this.drawProjectile(ctx, proj);
    }
    for (const fx of snapshot.effects) {
      this.drawEffect(ctx, fx, timeSec);
    }

    // ============================================================
    // 7. FOG OF WAR OVERLAY (Explored Dimming + Unexplored Shroud)
    // ============================================================
    if (!showAll && this.fogExplored && this.fogVisible) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const idx = ty * this.mapWidth + tx;
          const exp = this.fogExplored[idx];
          const vis = this.fogVisible[idx];
          if (vis === 1) continue;
          const p = this.tileToWorld(tx + 0.5, ty + 0.5);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - HALF_TILE_H - 1);
          ctx.lineTo(p.x + HALF_TILE_W + 1, p.y);
          ctx.lineTo(p.x, p.y + HALF_TILE_H + 1);
          ctx.lineTo(p.x - HALF_TILE_W - 1, p.y);
          ctx.closePath();
          ctx.fillStyle = exp === 1 ? 'rgba(6,10,16,0.46)' : 'rgba(5,8,13,0.96)';
          ctx.fill();
        }
      }
    }

    // ============================================================
    // 8. BUILDING PLACEMENT PREVIEW & SUPERWEAPON TARGETING RETICLE
    // ============================================================
    if (this.placementPreview) {
      const def = BUILDINGS[this.placementPreview.defId];
      if (def) {
        for (let dy = 0; dy < def.height; dy++) {
          for (let dx = 0; dx < def.width; dx++) {
            const p = this.tileToWorld(this.placementPreview.tileX + dx + 0.5, this.placementPreview.tileY + dy + 0.5);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - HALF_TILE_H);
            ctx.lineTo(p.x + HALF_TILE_W, p.y);
            ctx.lineTo(p.x, p.y + HALF_TILE_H);
            ctx.lineTo(p.x - HALF_TILE_W, p.y);
            ctx.closePath();
            ctx.fillStyle = this.placementPreview.valid ? 'rgba(105,240,174,0.42)' : 'rgba(255,23,68,0.48)';
            ctx.fill();
            ctx.strokeStyle = this.placementPreview.valid ? '#69f0ae' : '#ff1744';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
      }
    }

    if (this.superweaponAim) {
      const aim = this.superweaponAim;
      const p = this.tileToWorld(aim.hoverX, aim.hoverY);
      const rad = aim.type === 'nuke' ? 7 : aim.type === 'lightning' ? 6 : 3.6;
      const color = aim.type === 'nuke' ? '#76ff03' : aim.type === 'lightning' ? '#00e5ff' : aim.type === 'iron_curtain' ? '#ff1744' : '#448aff';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad * HALF_TILE_W, rad * HALF_TILE_H, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (aim.stage === 2 && aim.x1 !== undefined && aim.y1 !== undefined) {
        const p1 = this.tileToWorld(aim.x1, aim.y1);
        ctx.strokeStyle = '#80d8ff';
        ctx.beginPath();
        ctx.ellipse(p1.x, p1.y, 3.6 * HALF_TILE_W, 3.6 * HALF_TILE_H, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }

    ctx.restore();

    // ============================================================
    // 9. SCREEN-SPACE DRAG SELECTION BOX
    // ============================================================
    if (this.dragBox) {
      const x = Math.min(this.dragBox.x1, this.dragBox.x2);
      const y = Math.min(this.dragBox.y1, this.dragBox.y2);
      const w = Math.abs(this.dragBox.x2 - this.dragBox.x1);
      const h = Math.abs(this.dragBox.y2 - this.dragBox.y1);
      ctx.fillStyle = 'rgba(105,240,174,0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#76ff03';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
    }
  }

  private drawTile(
    ctx: CanvasRenderingContext2D,
    tile: TileData,
    tx: number,
    ty: number,
    cx: number,
    cy: number,
    timeSec: number
  ): void {
    const hash = ((tx * 73856093) ^ (ty * 19349663)) & 15;
    let fill = '#4c7c3e';

    if (tile.terrain === 'grass') {
      fill = hash < 4 ? '#4d7e3d' : hash < 9 ? '#548743' : hash < 13 ? '#467438' : '#5c9149';
    } else if (tile.terrain === 'snow') {
      fill = hash < 5 ? '#d7e6f2' : hash < 11 ? '#e2eef7' : '#ccdeec';
    } else if (tile.terrain === 'sand') {
      fill = hash < 5 ? '#d4b375' : hash < 11 ? '#dfc085' : '#c9a667';
    } else if (tile.terrain === 'urban') {
      fill = hash < 7 ? '#636c73' : '#596269';
    } else if (tile.terrain === 'road') {
      fill = '#383f45';
    } else if (tile.terrain === 'water') {
      const wave = Math.sin(timeSec * 2.4 + tx * 0.7 + ty * 0.5) * 10;
      fill = `rgb(${Math.round(28 + wave)},${Math.round(118 + wave)},${Math.round(168 + wave)})`;
    } else if (tile.terrain === 'deep_water') {
      const wave = Math.sin(timeSec * 2.0 + tx * 0.5 - ty * 0.4) * 8;
      fill = `rgb(${Math.round(14 + wave)},${Math.round(68 + wave)},${Math.round(122 + wave)})`;
    } else if (tile.terrain === 'bridge') {
      fill = tile.bridgeIntact === false ? '#16466d' : '#7a7772';
    } else if (tile.terrain === 'cliff') {
      fill = '#5d534a';
    }

    ctx.beginPath();
    ctx.moveTo(cx, cy - HALF_TILE_H);
    ctx.lineTo(cx + HALF_TILE_W + 0.5, cy);
    ctx.lineTo(cx, cy + HALF_TILE_H + 0.5);
    ctx.lineTo(cx - HALF_TILE_W - 0.5, cy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    // Crisp subtle isometric grid bevel
    if (tile.terrain !== 'water' && tile.terrain !== 'deep_water') {
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    // Elevated cliff rock block!
    if (tile.terrain === 'cliff') {
      drawIsoBox(ctx, cx, cy, HALF_TILE_W * 0.92, HALF_TILE_H * 0.92, 16, '#8d7b6c', '#69584a', '#4a3d33');
    }

    // Road lane dashes
    if (tile.terrain === 'road' && (tx + ty) % 2 === 0) {
      ctx.fillStyle = 'rgba(255,213,79,0.55)';
      ctx.fillRect(cx - 4, cy - 1, 8, 2);
    }

    // Intact bridge steel deck & rails
    if (tile.terrain === 'bridge' && tile.bridgeIntact !== false) {
      ctx.strokeStyle = '#cfd8dc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - HALF_TILE_W * 0.7, cy);
      ctx.lineTo(cx + HALF_TILE_W * 0.7, cy);
      ctx.stroke();
    }

    // Scorch craters!
    if ((tile.scorch ?? 0) > 0.1) {
      ctx.fillStyle = `rgba(18,16,14,${Math.min(0.68, tile.scorch! * 0.65)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 15, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gold Ore & Purple Gems!!
    if (tile.ore > 3) {
      const density = Math.ceil((tile.ore / 100) * 5);
      const shimmer = 0.75 + Math.sin(timeSec * 4 + tx + ty) * 0.25;
      for (let i = 0; i < density; i++) {
        const ox = ((i * 19 + hash * 7) % 28) - 14;
        const oy = ((i * 13 + hash * 5) % 14) - 7;
        if (tile.isGem) {
          ctx.fillStyle = i % 2 === 0 ? `rgba(224,64,251,${shimmer})` : `rgba(64,196,255,${shimmer})`;
          ctx.beginPath();
          ctx.moveTo(cx + ox, cy + oy - 6);
          ctx.lineTo(cx + ox + 4, cy + oy);
          ctx.lineTo(cx + ox, cy + oy + 3);
          ctx.lineTo(cx + ox - 4, cy + oy);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = i % 2 === 0 ? '#ffd54f' : '#ffb300';
          ctx.beginPath();
          ctx.arc(cx + ox, cy + oy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private drawCrate(ctx: CanvasRenderingContext2D, _c: CrateEntity, sx: number, sy: number, timeSec: number): void {
    const bob = Math.sin(timeSec * 4) * 2;
    drawIsoBox(ctx, sx, sy + bob, 11, 6, 11, '#d7a86e', '#a67c52', '#7d5a38');
    ctx.fillStyle = '#ffd700';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', sx, sy - 9 + bob);
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: ProjectileEntity): void {
    const pos = this.tileToWorld(p.x, p.y);
    const arcPx = Math.sin(p.progress * Math.PI) * p.arcHeight * 24;
    const py = pos.y - arcPx;

    ctx.save();
    if (p.type === 'v3' || p.type === 'rocket') {
      // Glowing smoke trail!
      const prev = this.tileToWorld(
        p.startX + (p.targetX - p.startX) * Math.max(0, p.progress - 0.12),
        p.startY + (p.targetY - p.startY) * Math.max(0, p.progress - 0.12)
      );
      const prevArc = Math.sin(Math.max(0, p.progress - 0.12) * Math.PI) * p.arcHeight * 24;
      ctx.strokeStyle = 'rgba(220,220,220,0.55)';
      ctx.lineWidth = p.type === 'v3' ? 4 : 2.2;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y - prevArc);
      ctx.lineTo(pos.x, py);
      ctx.stroke();

      ctx.fillStyle = p.type === 'v3' ? '#ff3d00' : p.color;
      ctx.beginPath();
      ctx.arc(pos.x, py, p.type === 'v3' ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.type === 'sonic') {
      ctx.strokeStyle = '#80deea';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pos.x, py, 7, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = p.isElite ? 8 : 4;
      ctx.beginPath();
      ctx.arc(pos.x, py, p.type === 'bomb' ? 5 : p.type === 'shell' ? 3.5 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawEffect(ctx: CanvasRenderingContext2D, fx: VisualEffect, timeSec: number): void {
    const t = Math.min(1, fx.age / Math.max(0.01, fx.duration));
    const p1 = this.tileToWorld(fx.x, fx.y);

    ctx.save();
    if (fx.kind === 'prism_beam' && fx.x2 !== undefined && fx.y2 !== undefined) {
      const p2 = this.tileToWorld(fx.x2, fx.y2);
      const alpha = 1 - t;
      const w = (fx.power ?? 1) * 4.5 * alpha;
      ctx.shadowColor = fx.color ?? '#00e5ff';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = fx.color ?? '#80d8ff';
      ctx.lineWidth = w + 3;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y - 26);
      ctx.lineTo(p2.x, p2.y - 10);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = Math.max(1.5, w * 0.55);
      ctx.stroke();
    } else if (fx.kind === 'tesla_arc' && fx.x2 !== undefined && fx.y2 !== undefined) {
      const p2 = this.tileToWorld(fx.x2, fx.y2);
      const alpha = 1 - t;
      ctx.shadowColor = '#40c4ff';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = fx.color ?? '#80d8ff';
      ctx.lineWidth = 2.5 * (fx.power ?? 1);
      this.drawJaggedLightning(ctx, p1.x, p1.y - 26, p2.x, p2.y - 10, 7, 12, fx.id);
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = 1.2;
      this.drawJaggedLightning(ctx, p1.x, p1.y - 26, p2.x, p2.y - 10, 7, 8, fx.id + 5);
    } else if (fx.kind === 'nuke_blast') {
      // EPIC NUCLEAR MUSHROOM CLOUD!!
      const r = (fx.radius ?? 7) * HALF_TILE_W * (0.25 + t * 1.1);
      const alpha = 1 - t;
      if (t < 0.2) {
        ctx.fillStyle = `rgba(255,255,220,${(1 - t / 0.2) * 0.85})`;
        ctx.beginPath();
        ctx.arc(p1.x, p1.y - 20, r * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Expanding ground shockwave ring
      ctx.strokeStyle = `rgba(255,190,60,${alpha * 0.9})`;
      ctx.lineWidth = 6 * alpha;
      ctx.beginPath();
      ctx.ellipse(p1.x, p1.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Rising fiery stem + mushroom cap
      const stemH = 140 * Math.min(1, t * 1.8);
      const grad = ctx.createRadialGradient(p1.x, p1.y - stemH, 10, p1.x, p1.y - stemH, 95);
      grad.addColorStop(0, `rgba(255,255,180,${alpha})`);
      grad.addColorStop(0.4, `rgba(255,109,0,${alpha * 0.92})`);
      grad.addColorStop(0.75, `rgba(118,255,3,${alpha * 0.6})`);
      grad.addColorStop(1, 'rgba(30,30,30,0)');
      ctx.fillStyle = `rgba(255,120,20,${alpha * 0.7})`;
      ctx.fillRect(p1.x - 16, p1.y - stemH, 32, stemH);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p1.x, p1.y - stemH, 82 * (0.5 + t * 0.6), 44 * (0.5 + t * 0.6), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'lightning_bolt') {
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 22;
      ctx.strokeStyle = `rgba(180,245,255,${1 - t})`;
      ctx.lineWidth = 4;
      this.drawJaggedLightning(ctx, p1.x + (Math.random() - 0.5) * 35, p1.y - 320, p1.x, p1.y, 10, 20, fx.id);
      ctx.fillStyle = `rgba(180,245,255,${(1 - t) * 0.55})`;
      ctx.beginPath();
      ctx.ellipse(p1.x, p1.y, 44 * (0.4 + t), 22 * (0.4 + t), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'lightning_storm') {
      // Swirling dark storm clouds overhead!
      const alpha = Math.min(0.65, (1 - t) * 1.4);
      const rad = (fx.radius ?? 6) * HALF_TILE_W;
      const grad = ctx.createRadialGradient(p1.x, p1.y - 160, 20, p1.x, p1.y - 160, rad);
      grad.addColorStop(0, `rgba(20,35,60,${alpha})`);
      grad.addColorStop(0.6, `rgba(10,20,40,${alpha * 0.8})`);
      grad.addColorStop(1, 'rgba(10,20,40,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p1.x + Math.sin(timeSec * 2) * 12, p1.y - 160, rad, rad * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'chrono_warp' || fx.kind === 'iron_curtain' || fx.kind === 'radar_ping') {
      const r = (fx.radius ?? 2) * HALF_TILE_W * (0.3 + t * 0.9);
      ctx.strokeStyle = fx.color ?? '#448aff';
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(p1.x, p1.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.kind === 'text_popup' && fx.text) {
      ctx.globalAlpha = 1 - t * 0.85;
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(fx.text, p1.x + 1, p1.y - 24 - t * 34 + 1);
      ctx.fillStyle = fx.color ?? '#ffd700';
      ctx.fillText(fx.text, p1.x, p1.y - 24 - t * 34);
    } else {
      // Explosions / C4 / Muzzle / Heal sparks
      const maxR =
        fx.kind === 'explosion_large' || fx.kind === 'c4_blast'
          ? 42
          : fx.kind === 'explosion_med'
          ? 24
          : 12;
      const r = maxR * (0.25 + t * 0.85);
      const grad = ctx.createRadialGradient(p1.x, p1.y - 6, 1, p1.x, p1.y - 6, r);
      grad.addColorStop(0, `rgba(255,255,210,${1 - t})`);
      grad.addColorStop(0.45, fx.kind === 'heal_spark' ? `rgba(105,240,174,${1 - t})` : `rgba(255,110,0,${(1 - t) * 0.9})`);
      grad.addColorStop(1, 'rgba(30,20,20,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p1.x, p1.y - 6, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawJaggedLightning(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    segments: number,
    jitter: number,
    seed: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = 1; i < segments; i++) {
      const f = i / segments;
      const jx = Math.sin(seed * 13.7 + i * 7.1) * jitter;
      const jy = Math.cos(seed * 9.3 + i * 5.7) * jitter * 0.6;
      ctx.lineTo(x1 + (x2 - x1) * f + jx, y1 + (y2 - y1) * f + jy);
    }
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  private isTileExplored(tx: number, ty: number, showAll: boolean): boolean {
    if (showAll || !this.fogExplored) return true;
    if (tx < 0 || ty < 0 || tx >= this.mapWidth || ty >= this.mapHeight) return false;
    return this.fogExplored[ty * this.mapWidth + tx] === 1;
  }

  private isTileVisible(tx: number, ty: number, showAll: boolean): boolean {
    if (showAll || !this.fogVisible) return true;
    if (tx < 0 || ty < 0 || tx >= this.mapWidth || ty >= this.mapHeight) return false;
    return this.fogVisible[ty * this.mapWidth + tx] === 1;
  }
}
