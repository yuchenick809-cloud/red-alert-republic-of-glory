import type { StateSnapshot, TileData } from '../shared/types';
import type { IsometricRenderer } from './Renderer';

// ============================================================
// Interactive Red Alert 2 Tactical Radar Minimap
// ============================================================

export class MinimapRenderer {
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  private terrainCache: HTMLCanvasElement;
  private mapW = 1;
  private mapH = 1;
  private dirtyTerrain = true;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Minimap 2D context failed');
    this.ctx = ctx;
    this.terrainCache = document.createElement('canvas');
  }

  public setMapSize(w: number, h: number): void {
    this.mapW = w;
    this.mapH = h;
    this.terrainCache.width = w;
    this.terrainCache.height = h;
    this.dirtyTerrain = true;
  }

  public markTerrainDirty(): void {
    this.dirtyTerrain = true;
  }

  private rebuildTerrainCache(tiles: TileData[]): void {
    const tctx = this.terrainCache.getContext('2d')!;
    const img = tctx.createImageData(this.mapW, this.mapH);
    const d = img.data;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      let r = 68, g = 112, b = 56;
      if (t.terrain === 'snow') { r = 205; g = 222; b = 236; }
      else if (t.terrain === 'sand') { r = 206; g = 174; b = 112; }
      else if (t.terrain === 'urban') { r = 92; g = 100; b = 106; }
      else if (t.terrain === 'road') { r = 56; g = 62; b = 68; }
      else if (t.terrain === 'water') { r = 28; g = 114; b = 164; }
      else if (t.terrain === 'deep_water') { r = 16; g = 68; b = 118; }
      else if (t.terrain === 'cliff') { r = 105; g = 88; b = 74; }
      else if (t.terrain === 'bridge') { r = t.bridgeIntact === false ? 22 : 165; g = t.bridgeIntact === false ? 72 : 160; b = t.bridgeIntact === false ? 110 : 150; }
      if (t.ore > 8) {
        if (t.isGem) { r = 220; g = 75; b = 250; }
        else { r = 248; g = 200; b = 45; }
      }
      const p = i * 4;
      d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
    this.dirtyTerrain = false;
  }

  public render(
    snapshot: StateSnapshot,
    localPlayerId: string,
    renderer: IsometricRenderer,
    tiles: TileData[],
    fogEnabled: boolean
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const player = snapshot.players[localPlayerId];

    // Radar Offline when no Airforce HQ / Radar Tower OR Low Power!!
    if (!player || !player.hasRadar) {
      ctx.fillStyle = '#091015';
      ctx.fillRect(0, 0, w, h);
      // Animated retro CRT static lines!
      ctx.fillStyle = 'rgba(220,40,40,0.14)';
      for (let y = 0; y < h; y += 3) {
        if (Math.random() < 0.35) ctx.fillRect(0, y, w, 1);
      }
      ctx.fillStyle = '#ef5350';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(player?.lowPower ? '⚡ 电力不足 — 雷达离线' : '📡 需要雷达 / 空指部', w / 2, h / 2 - 4);
      ctx.fillStyle = '#90a4ae';
      ctx.font = '11px monospace';
      ctx.fillText('RADAR OFFLINE', w / 2, h / 2 + 16);
      return;
    }

    if (this.dirtyTerrain || snapshot.tick % 40 === 0) {
      this.rebuildTerrainCache(tiles);
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrainCache, 0, 0, w, h);

    const sx = w / this.mapW;
    const sy = h / this.mapH;
    const showAll = !fogEnabled || player.spySatelliteActive || player.shroudRevealed;

    // Fog shroud on minimap
    if (!showAll && renderer.fogExplored) {
      ctx.fillStyle = 'rgba(4,7,12,0.92)';
      for (let ty = 0; ty < this.mapH; ty += 2) {
        for (let tx = 0; tx < this.mapW; tx += 2) {
          if (renderer.fogExplored[ty * this.mapW + tx] === 0) {
            ctx.fillRect(tx * sx, ty * sy, sx * 2.2, sy * 2.2);
          }
        }
      }
    }

    // Draw Buildings
    for (const b of snapshot.buildings) {
      if (!showAll && renderer.fogExplored && renderer.fogExplored[Math.floor(b.y) * this.mapW + Math.floor(b.x)] === 0) continue;
      const owner = snapshot.players[b.garrisonOwnerId ?? b.ownerId];
      ctx.fillStyle = owner ? owner.color : '#cfd8dc';
      ctx.fillRect(b.tileX * sx, b.tileY * sy, Math.max(3, b.width * sx), Math.max(3, b.height * sy));
    }

    // Draw Units
    for (const u of snapshot.units) {
      const owner = snapshot.players[u.ownerId];
      const isAlly = u.ownerId === localPlayerId || (owner && owner.team > 0 && owner.team === player.team);
      if (!isAlly && !showAll && renderer.fogVisible && renderer.fogVisible[Math.floor(u.y) * this.mapW + Math.floor(u.x)] === 0) {
        continue;
      }
      ctx.fillStyle = owner ? owner.color : '#fff';
      ctx.fillRect(u.x * sx - 1.5, u.y * sy - 1.5, 3, 3);
    }

    // Radar ping rings
    for (const fx of snapshot.effects) {
      if (fx.kind === 'radar_ping' || fx.kind === 'nuke_blast') {
        const t = fx.age / fx.duration;
        ctx.strokeStyle = fx.color ?? '#ff1744';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(fx.x * sx, fx.y * sy, 6 + t * 22, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Current Camera Viewport Diamond!
    const rect = renderer.canvas.getBoundingClientRect();
    const hw = rect.width / 2 / renderer.camera.zoom;
    const hh = rect.height / 2 / renderer.camera.zoom;
    const c1 = renderer.worldToTile(renderer.camera.x - hw, renderer.camera.y - hh);
    const c2 = renderer.worldToTile(renderer.camera.x + hw, renderer.camera.y - hh);
    const c3 = renderer.worldToTile(renderer.camera.x + hw, renderer.camera.y + hh);
    const c4 = renderer.worldToTile(renderer.camera.x - hw, renderer.camera.y + hh);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(c1.x * sx, c1.y * sy);
    ctx.lineTo(c2.x * sx, c2.y * sy);
    ctx.lineTo(c3.x * sx, c3.y * sy);
    ctx.lineTo(c4.x * sx, c4.y * sy);
    ctx.closePath();
    ctx.stroke();
  }

  public screenToTile(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x: nx * this.mapW, y: ny * this.mapH };
  }
}
