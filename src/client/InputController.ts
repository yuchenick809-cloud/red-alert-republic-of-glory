import { BUILDINGS, UNITS } from '../shared/catalog';
import type { BuildTab, BuildingEntity, PlayerCommand, StateSnapshot, SuperweaponType, UnitEntity } from '../shared/types';
import type { AudioEngine } from './AudioEngine';
import type { MinimapRenderer } from './MinimapRenderer';
import type { IsometricRenderer } from './Renderer';

export type CursorMode = 'normal' | 'attack_move' | 'repair' | 'sell' | 'place' | 'superweapon';

export interface InputHost {
  getSnapshot(): StateSnapshot | null;
  getLocalPlayerId(): string;
  canPlaceLocally(defId: string, tx: number, ty: number): boolean;
  dispatchCommand(cmd: PlayerCommand): void;
  setActiveTab(tab: BuildTab): void;
  onModeChanged(): void;
  focusChat(): void;
  jumpToLastAlert(): void;
}

export class InputController {
  public selectedUnitIds = new Set<number>();
  public selectedBuildingId: number | null = null;
  public cursorMode: CursorMode = 'normal';
  public placingDefId: string | null = null;
  public aimingSw: { type: SuperweaponType; stage: 1 | 2; x1?: number; y1?: number } | null = null;

  private controlGroups = new Map<number, number[]>();
  private keysDown = new Set<string>();
  private isDraggingBox = false;
  private isPanning = false;
  private isMinimapDragging = false;
  private panStartX = 0;
  private panStartY = 0;
  private camStartX = 0;
  private camStartY = 0;
  private lastClickTime = 0;
  private lastClickedUnitDef: string | null = null;

  private renderer: IsometricRenderer;
  private minimap: MinimapRenderer;
  private audio: AudioEngine;
  private host: InputHost;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;

  constructor(renderer: IsometricRenderer, minimap: MinimapRenderer, audio: AudioEngine, host: InputHost) {
    this.renderer = renderer;
    this.minimap = minimap;
    this.audio = audio;
    this.host = host;

    this.boundKeyDown = (e) => this.onKeyDown(e);
    this.boundKeyUp = (e) => this.onKeyUp(e);
    this.attachEvents();
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
  }

  public startBuildingPlacement(defId: string): void {
    this.cursorMode = 'place';
    this.placingDefId = defId;
    this.aimingSw = null;
    this.renderer.superweaponAim = null;
    this.host.onModeChanged();
  }

  public startSuperweaponAim(type: SuperweaponType): void {
    this.cursorMode = 'superweapon';
    this.placingDefId = null;
    this.renderer.placementPreview = null;
    this.aimingSw = { type, stage: 1 };
    this.host.onModeChanged();
  }

  public setToolMode(mode: 'normal' | 'repair' | 'sell' | 'attack_move'): void {
    this.cursorMode = this.cursorMode === mode ? 'normal' : mode;
    this.placingDefId = null;
    this.aimingSw = null;
    this.renderer.placementPreview = null;
    this.renderer.superweaponAim = null;
    this.host.onModeChanged();
  }

  public cancelModes(): void {
    this.cursorMode = 'normal';
    this.placingDefId = null;
    this.aimingSw = null;
    this.renderer.placementPreview = null;
    this.renderer.superweaponAim = null;
    this.host.onModeChanged();
  }

  public updateCamera(dt: number): void {
    const panSpeed = 620 / this.renderer.camera.zoom;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) dy -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) dy += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) dx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) dx += 1;
    // Wait: A/S/D are RTS hotkeys when units are selected! Let's use Arrow keys + Middle-Mouse-Drag + Minimap + WASD only if Shift or no unit hotkey conflict -> Actually Arrows + Right/Middle drag + Minimap is super clean; let's bind Arrow keys & IJKL for keyboard pan so A (attack-move), S (stop), D (deploy) work instantaneously like classic RA2!
    dx = 0;
    dy = 0;
    if (this.keysDown.has('ArrowUp')) dy -= 1;
    if (this.keysDown.has('ArrowDown')) dy += 1;
    if (this.keysDown.has('ArrowLeft')) dx -= 1;
    if (this.keysDown.has('ArrowRight')) dx += 1;

    if (dx !== 0 || dy !== 0) {
      this.renderer.camera.x += dx * panSpeed * dt;
      this.renderer.camera.y += dy * panSpeed * dt;
      this.renderer.clampCamera();
    }
  }

  private attachEvents(): void {
    const canvas = this.renderer.canvas;
    const mm = this.minimap.canvas;

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    mm.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      if (e.button === 1) {
        // Middle mouse drag pan!
        this.isPanning = true;
        this.panStartX = e.clientX;
        this.panStartY = e.clientY;
        this.camStartX = this.renderer.camera.x;
        this.camStartY = this.renderer.camera.y;
        return;
      }

      const tile = this.renderer.screenToTile(e.clientX, e.clientY);

      if (e.button === 2) {
        // Right click cancels special modes OR issues context command!
        if (this.cursorMode !== 'normal') {
          this.cancelModes();
          return;
        }
        this.handleRightClick(tile.x, tile.y, e.ctrlKey, e.altKey);
        return;
      }

      if (e.button === 0) {
        this.handleLeftDown(e, tile.x, tile.y);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isPanning) {
        const dx = (e.clientX - this.panStartX) / this.renderer.camera.zoom;
        const dy = (e.clientY - this.panStartY) / this.renderer.camera.zoom;
        this.renderer.camera.x = this.camStartX - dx;
        this.renderer.camera.y = this.camStartY - dy;
        this.renderer.clampCamera();
        return;
      }

      if (this.isDraggingBox && this.renderer.dragBox) {
        const rect = canvas.getBoundingClientRect();
        this.renderer.dragBox.x2 = e.clientX - rect.left;
        this.renderer.dragBox.y2 = e.clientY - rect.top;
      }

      const tile = this.renderer.screenToTile(e.clientX, e.clientY);
      this.renderer.hoverTile = tile;

      if (this.cursorMode === 'place' && this.placingDefId) {
        const def = BUILDINGS[this.placingDefId];
        if (def) {
          const tx = Math.floor(tile.x - def.width / 2 + 0.5);
          const ty = Math.floor(tile.y - def.height / 2 + 0.5);
          this.renderer.placementPreview = {
            defId: this.placingDefId,
            tileX: tx,
            tileY: ty,
            valid: this.host.canPlaceLocally(this.placingDefId, tx, ty),
          };
        }
      } else if (this.cursorMode === 'superweapon' && this.aimingSw) {
        this.renderer.superweaponAim = {
          ...this.aimingSw,
          hoverX: tile.x,
          hoverY: tile.y,
        };
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 1) this.isPanning = false;
      if (e.button === 0 && this.isMinimapDragging) this.isMinimapDragging = false;
      if (e.button === 0 && this.isDraggingBox) {
        this.finishDragBox(e.shiftKey);
      }
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.renderer.camera.zoom = Math.max(0.55, Math.min(1.85, this.renderer.camera.zoom * factor));
      },
      { passive: false }
    );

    // Minimap interactions (Left = Pan Camera, Right = Move/Attack-Move Army!)
    mm.addEventListener('mousedown', (e) => {
      const t = this.minimap.screenToTile(e.clientX, e.clientY);
      if (e.button === 0) {
        this.isMinimapDragging = true;
        this.renderer.centerOnTile(t.x, t.y);
        this.renderer.clampCamera();
      } else if (e.button === 2 && this.selectedUnitIds.size > 0) {
        this.host.dispatchCommand({
          type: 'attack_move',
          unitIds: Array.from(this.selectedUnitIds),
          x: t.x,
          y: t.y,
        });
        this.audio.playSfx('order');
      }
    });

    mm.addEventListener('mousemove', (e) => {
      if (!this.isMinimapDragging) return;
      const t = this.minimap.screenToTile(e.clientX, e.clientY);
      this.renderer.centerOnTile(t.x, t.y);
      this.renderer.clampCamera();
    });

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
  }

  private handleLeftDown(e: MouseEvent, tx: number, ty: number): void {
    const snap = this.host.getSnapshot();
    const myId = this.host.getLocalPlayerId();
    if (!snap) return;

    // 1. Building placement
    if (this.cursorMode === 'place' && this.placingDefId && this.renderer.placementPreview) {
      const prev = this.renderer.placementPreview;
      if (prev.valid) {
        this.host.dispatchCommand({
          type: 'place_building',
          defId: prev.defId,
          tileX: prev.tileX,
          tileY: prev.tileY,
        });
        this.audio.playSfx('build_place');
        this.cancelModes();
      } else {
        this.audio.playSfx('alert');
      }
      return;
    }

    // 2. Superweapon firing!
    if (this.cursorMode === 'superweapon' && this.aimingSw) {
      if (this.aimingSw.type === 'chronosphere' && this.aimingSw.stage === 1) {
        this.aimingSw.stage = 2;
        this.aimingSw.x1 = tx;
        this.aimingSw.y1 = ty;
        this.audio.playSfx('select');
        return;
      }
      this.host.dispatchCommand({
        type: 'fire_superweapon',
        swType: this.aimingSw.type,
        x: this.aimingSw.stage === 2 ? this.aimingSw.x1! : tx,
        y: this.aimingSw.stage === 2 ? this.aimingSw.y1! : ty,
        x2: this.aimingSw.stage === 2 ? tx : undefined,
        y2: this.aimingSw.stage === 2 ? ty : undefined,
      });
      this.audio.playSfx('chrono');
      this.cancelModes();
      return;
    }

    // 3. Repair or Sell mode
    if (this.cursorMode === 'repair' || this.cursorMode === 'sell') {
      const b = this.findBuildingAt(snap, tx, ty);
      if (b && b.ownerId === myId) {
        this.host.dispatchCommand({
          type: this.cursorMode === 'repair' ? 'toggle_repair' : 'sell_building',
          buildingId: b.id,
        });
        this.audio.playSfx('click');
      }
      return;
    }

    // 4. Attack-move click
    if (this.cursorMode === 'attack_move' && this.selectedUnitIds.size > 0) {
      this.host.dispatchCommand({
        type: 'attack_move',
        unitIds: Array.from(this.selectedUnitIds),
        x: tx,
        y: ty,
      });
      this.audio.playSfx('order');
      this.cancelModes();
      return;
    }

    // 5. Ctrl+Left-Click Force Attack ground!
    if (e.ctrlKey && this.selectedUnitIds.size > 0) {
      this.host.dispatchCommand({
        type: 'force_attack',
        unitIds: Array.from(this.selectedUnitIds),
        x: tx,
        y: ty,
      });
      this.audio.playSfx('order');
      return;
    }

    // 6. Start Drag Box Selection!
    const rect = this.renderer.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.isDraggingBox = true;
    this.renderer.dragBox = { x1: sx, y1: sy, x2: sx, y2: sy };
  }

  private finishDragBox(shiftKey: boolean): void {
    this.isDraggingBox = false;
    const box = this.renderer.dragBox;
    this.renderer.dragBox = null;
    if (!box) return;

    const snap = this.host.getSnapshot();
    const myId = this.host.getLocalPlayerId();
    if (!snap) return;

    const minX = Math.min(box.x1, box.x2);
    const maxX = Math.max(box.x1, box.x2);
    const minY = Math.min(box.y1, box.y2);
    const maxY = Math.max(box.y1, box.y2);
    const isClick = maxX - minX < 8 && maxY - minY < 8;

    if (isClick) {
      const rect = this.renderer.canvas.getBoundingClientRect();
      const tile = this.renderer.screenToTile(box.x1 + rect.left, box.y1 + rect.top);
      const unit = this.findUnitAt(snap, tile.x, tile.y, myId);

      if (unit) {
        const now = performance.now();
        // Double click on same unit type -> Select all of same type on screen! Or if MCV already selected -> Deploy!
        if (now - this.lastClickTime < 350 && this.lastClickedUnitDef === unit.defId) {
          if (UNITS[unit.defId]?.abilities.includes('deploy_mcv') && this.selectedUnitIds.has(unit.id)) {
            this.host.dispatchCommand({ type: 'deploy', unitIds: [unit.id] });
            this.audio.playSfx('build_place');
            return;
          }
          this.selectedBuildingId = null;
          this.selectedUnitIds.clear();
          for (const u of snap.units) {
            if (u.ownerId === myId && u.defId === unit.defId) {
              const sp = this.renderer.tileToScreen(u.x, u.y);
              if (sp.x >= 0 && sp.x <= rect.width && sp.y >= 0 && sp.y <= rect.height) {
                this.selectedUnitIds.add(u.id);
              }
            }
          }
        } else {
          this.selectedBuildingId = null;
          if (!shiftKey) this.selectedUnitIds.clear();
          this.selectedUnitIds.add(unit.id);
        }
        this.lastClickTime = now;
        this.lastClickedUnitDef = unit.defId;
        this.audio.playSfx('select');
        this.host.onModeChanged();
        return;
      }

      // Check building click
      const b = this.findBuildingAt(snap, tile.x, tile.y);
      if (b && (b.ownerId === myId || b.garrisonOwnerId === myId)) {
        this.selectedUnitIds.clear();
        this.selectedBuildingId = b.id;
        // Clicking a Barracks/WarFactory sets it as Primary if already selected!
        this.audio.playSfx('select');
        this.host.onModeChanged();
        return;
      }

      if (!shiftKey) {
        this.selectedUnitIds.clear();
        this.selectedBuildingId = null;
        this.host.onModeChanged();
      }
      return;
    }

    // Box selection!
    if (!shiftKey) this.selectedUnitIds.clear();
    this.selectedBuildingId = null;
    for (const u of snap.units) {
      if (u.ownerId !== myId) continue;
      const sp = this.renderer.tileToScreen(u.x, u.y);
      if (sp.x >= minX && sp.x <= maxX && sp.y >= minY && sp.y <= maxY) {
        this.selectedUnitIds.add(u.id);
      }
    }
    if (this.selectedUnitIds.size > 0) this.audio.playSfx('select');
    this.host.onModeChanged();
  }

  private handleRightClick(tx: number, ty: number, ctrlKey: boolean, altKey: boolean): void {
    const snap = this.host.getSnapshot();
    const myId = this.host.getLocalPlayerId();
    if (!snap) return;

    // If a production building is selected, right-click sets its Rally Point!
    if (this.selectedBuildingId !== null && this.selectedUnitIds.size === 0) {
      this.host.dispatchCommand({ type: 'set_rally', buildingId: this.selectedBuildingId, x: tx, y: ty });
      this.audio.playSfx('order');
      return;
    }

    const ids = Array.from(this.selectedUnitIds);
    if (ids.length === 0) return;

    if (ctrlKey) {
      this.host.dispatchCommand({ type: 'force_attack', unitIds: ids, x: tx, y: ty });
      this.audio.playSfx('order');
      return;
    }

    if (altKey) {
      this.host.dispatchCommand({ type: 'move', unitIds: ids, x: tx, y: ty, forceMove: true });
      this.audio.playSfx('order');
      return;
    }

    const myUnits = snap.units.filter((u) => this.selectedUnitIds.has(u.id));
    const hasEngineerOrSpy = myUnits.some((u) => {
      const a = UNITS[u.defId]?.abilities ?? [];
      return a.includes('engineer') || a.includes('spy');
    });
    const hasGarrisonInf = myUnits.some((u) => UNITS[u.defId]?.abilities.includes('garrison_capable'));

    // Check enemy or friendly unit clicked
    const hitUnit = this.findUnitAt(snap, tx, ty);
    if (hitUnit) {
      const me = snap.players[myId];
      const other = snap.players[hitUnit.ownerId];
      const isAlly = hitUnit.ownerId === myId || (me && other && me.team > 0 && me.team === other.team);
      if (isAlly && UNITS[hitUnit.defId]?.cargoCapacity && myUnits.some((u) => UNITS[u.defId]?.category === 'infantry')) {
        this.host.dispatchCommand({ type: 'enter_target', unitIds: ids, targetId: hitUnit.id });
        this.audio.playSfx('order');
        return;
      }
      if (!isAlly) {
        this.host.dispatchCommand({ type: 'attack_target', unitIds: ids, targetId: hitUnit.id });
        this.audio.playSfx('order');
        return;
      }
    }

    // Check building clicked
    const hitB = this.findBuildingAt(snap, tx, ty);
    if (hitB) {
      const bDef = BUILDINGS[hitB.defId];
      const me = snap.players[myId];
      const other = snap.players[hitB.ownerId];
      const isAlly = hitB.ownerId === myId || (me && other && me.team > 0 && me.team === other.team);

      if (bDef?.garrisonCapacity && hasGarrisonInf && (!hitB.garrisonOwnerId || hitB.garrisonOwnerId === myId)) {
        this.host.dispatchCommand({ type: 'enter_target', unitIds: ids, targetId: hitB.id });
        this.audio.playSfx('order');
        return;
      }
      if (hasEngineerOrSpy && (hitB.ownerId === 'neutral' || !isAlly || hitB.hp < hitB.maxHp)) {
        this.host.dispatchCommand({ type: 'enter_target', unitIds: ids, targetId: hitB.id });
        this.audio.playSfx('order');
        return;
      }
      if (!isAlly && hitB.ownerId !== 'neutral') {
        this.host.dispatchCommand({ type: 'attack_target', unitIds: ids, targetId: hitB.id });
        this.audio.playSfx('order');
        return;
      }
      if (hitB.garrisonOwnerId && hitB.garrisonOwnerId !== myId) {
        this.host.dispatchCommand({ type: 'attack_target', unitIds: ids, targetId: hitB.id });
        this.audio.playSfx('order');
        return;
      }
    }

    // Normal Move order!
    this.host.dispatchCommand({ type: 'move', unitIds: ids, x: tx, y: ty });
    this.audio.playSfx('order');
  }

  private onKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.keysDown.add(e.code);

    if (e.code === 'Escape') {
      this.cancelModes();
      return;
    }
    if (e.code === 'Enter') {
      e.preventDefault();
      this.host.focusChat();
      return;
    }

    // Sidebar Tabs: Q / W / E / R
    if (e.code === 'KeyQ') { this.host.setActiveTab('structures'); return; }
    if (e.code === 'KeyW') { this.host.setActiveTab('defenses'); return; }
    if (e.code === 'KeyE') { this.host.setActiveTab('infantry'); return; }
    if (e.code === 'KeyR') { this.host.setActiveTab('vehicles'); return; }

    // Camera Home to ConYard / MCV: H
    if (e.code === 'KeyH') {
      const snap = this.host.getSnapshot();
      const myId = this.host.getLocalPlayerId();
      if (snap) {
        const anchor =
          snap.buildings.find((b) => b.ownerId === myId && BUILDINGS[b.defId]?.isConYard) ??
          snap.units.find((u) => u.ownerId === myId && UNITS[u.defId]?.abilities.includes('deploy_mcv')) ??
          snap.buildings.find((b) => b.ownerId === myId);
        if (anchor) this.renderer.centerOnTile(anchor.x, anchor.y);
      }
      return;
    }

    // Space -> Jump to last radar alert!
    if (e.code === 'Space') {
      e.preventDefault();
      this.host.jumpToLastAlert();
      return;
    }

    // Unit commands
    const ids = Array.from(this.selectedUnitIds);
    if (e.code === 'KeyA' && ids.length > 0) {
      this.setToolMode('attack_move');
      return;
    }
    if (e.code === 'KeyD') {
      if (ids.length > 0) {
        this.host.dispatchCommand({ type: 'deploy', unitIds: ids });
        this.audio.playSfx('select');
      } else if (this.selectedBuildingId !== null) {
        const snap = this.host.getSnapshot();
        const b = snap?.buildings.find((x) => x.id === this.selectedBuildingId);
        if (b && BUILDINGS[b.defId]?.isConYard) {
          this.host.dispatchCommand({ type: 'pack_mcv', buildingId: b.id });
        } else if (b && b.garrisonedIds.length > 0) {
          this.host.dispatchCommand({ type: 'evacuate', entityId: b.id });
        }
      }
      return;
    }
    if (e.code === 'KeyS' && ids.length > 0) {
      this.host.dispatchCommand({ type: 'stop', unitIds: ids });
      return;
    }
    if (e.code === 'KeyG' && ids.length > 0) {
      this.host.dispatchCommand({ type: 'guard', unitIds: ids });
      return;
    }
    if (e.code === 'KeyX' && ids.length > 0) {
      this.host.dispatchCommand({ type: 'scatter', unitIds: ids });
      return;
    }

    // Control Groups: Ctrl+1..9 assign, 1..9 recall!
    const digitMatch = /^Digit([1-9])$/.exec(e.code);
    if (digitMatch) {
      const grp = Number(digitMatch[1]);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        this.controlGroups.set(grp, ids);
        this.audio.playSfx('click');
      } else {
        const saved = this.controlGroups.get(grp);
        const snap = this.host.getSnapshot();
        if (saved && snap) {
          const alive = saved.filter((id) => snap.units.some((u) => u.id === id));
          this.selectedUnitIds = new Set(alive);
          this.selectedBuildingId = null;
          if (alive.length > 0) {
            const first = snap.units.find((u) => u.id === alive[0]);
            if (first && e.shiftKey) this.renderer.centerOnTile(first.x, first.y);
            this.audio.playSfx('select');
          }
          this.host.onModeChanged();
        }
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private findUnitAt(snap: StateSnapshot, tx: number, ty: number, ownerFilter?: string): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestD = 1.15;
    for (const u of snap.units) {
      if (ownerFilter && u.ownerId !== ownerFilter) continue;
      const d = Math.hypot(u.x - tx, u.y - ty);
      const hitR = Math.max(0.75, (UNITS[u.defId]?.radius ?? 0.5) * 1.65);
      if (d < hitR && d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  private findBuildingAt(snap: StateSnapshot, tx: number, ty: number): BuildingEntity | null {
    for (const b of snap.buildings) {
      if (tx >= b.tileX - 0.1 && tx <= b.tileX + b.width + 0.1 && ty >= b.tileY - 0.1 && ty <= b.tileY + b.height + 0.1) {
        return b;
      }
    }
    return null;
  }
}
