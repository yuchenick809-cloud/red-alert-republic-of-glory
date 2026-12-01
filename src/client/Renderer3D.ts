import * as THREE from 'three';
import { BUILDINGS, UNITS } from '../shared/catalog';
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
import { type BuildingModelRig, createBuildingModel } from './models/BuildingModels';
import { Terrain3D } from './models/Terrain3D';
import { textures } from './models/TextureFactory';
import { type UnitModelRig, createUnitModel } from './models/UnitModels';

// ============================================================
// True 3D Isometric PBR Engine (Three.js WebGL + Crisp 2D HUD Overlay)
// ============================================================

export interface CameraState {
  x: number; // Target tile X on ground plane
  y: number; // Target tile Z (map Y) on ground plane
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

interface BuildingInstance {
  rig: BuildingModelRig;
  ownerColor: string;
  selRing: THREE.Mesh;
  ironShell: THREE.Mesh;
  smokeGroup: THREE.Group;
}

interface UnitInstance {
  rig: UnitModelRig;
  ownerColor: string;
  selRing: THREE.Mesh;
  ironShell: THREE.Mesh;
  lastX: number;
  lastY: number;
  walkPhase: number;
}

export class IsometricRenderer {
  public canvas: HTMLCanvasElement;
  public overlayCanvas: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;

  private glRenderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private orthoCam: THREE.OrthographicCamera;
  private sunLight: THREE.DirectionalLight;

  public camera: CameraState = { x: 20, y: 20, zoom: 1.0 };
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

  private terrain3D: Terrain3D | null = null;
  private buildingInstances = new Map<number, BuildingInstance>();
  private unitInstances = new Map<number, UnitInstance>();
  private projectileMeshes = new Map<number, THREE.Object3D>();
  private crateMeshes = new Map<number, THREE.Group>();
  private radMeshes = new Map<number, THREE.Mesh>();
  private vfxGroup = new THREE.Group();
  private placementGroup = new THREE.Group();
  private lastPreviewKey = '';

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private shakeTime = 0;
  private shakeIntensity = 0;
  private frustumBase = 15.5;
  private tilesDirty = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    textures.init();

    // Create transparent 2D HUD overlay canvas matched cleanly over the WebGL canvas
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.style.position = 'absolute';
    this.overlayCanvas.style.inset = '0';
    this.overlayCanvas.style.width = '100%';
    this.overlayCanvas.style.height = '100%';
    this.overlayCanvas.style.pointerEvents = 'none';
    this.overlayCanvas.style.zIndex = '4';
    canvas.parentElement?.appendChild(this.overlayCanvas);
    this.octx = this.overlayCanvas.getContext('2d')!;

    this.glRenderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.glRenderer.shadowMap.enabled = true;
    this.glRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.glRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.glRenderer.toneMappingExposure = 1.12;
    this.glRenderer.setClearColor(0x090d14, 1);

    this.scene = new THREE.Scene();

    // Classic Red Alert 2 Orthographic Isometric Camera
    this.orthoCam = new THREE.OrthographicCamera(-20, 20, 14, -14, 0.5, 220);

    // Rich outdoor military lighting rig (Sun + Sky Hemisphere + Subtle Cool Rim)
    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x3b4436, 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff4dd, 2.15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight(0x64b5f6, 0.5);
    rim.position.set(-30, 18, -25);
    this.scene.add(rim);

    this.scene.add(this.vfxGroup);
    this.scene.add(this.placementGroup);
  }

  public dispose(): void {
    this.overlayCanvas.remove();
    this.glRenderer.dispose();
  }

  public setMap(mapDef: MapDef, tiles: TileData[]): void {
    this.mapDef = mapDef;
    this.mapWidth = mapDef.width;
    this.mapHeight = mapDef.height;
    this.tiles = tiles;

    if (this.terrain3D) {
      this.scene.remove(this.terrain3D.group);
    }
    this.terrain3D = new Terrain3D(mapDef, tiles);
    this.scene.add(this.terrain3D.group);

    // Theme-tuned atmosphere lighting
    if (mapDef.theme === 'snow') {
      this.sunLight.color.setHex(0xf2f7ff);
      this.sunLight.intensity = 2.05;
    } else if (mapDef.theme === 'desert') {
      this.sunLight.color.setHex(0xffe6b3);
      this.sunLight.intensity = 2.35;
    } else {
      this.sunLight.color.setHex(0xfff5df);
      this.sunLight.intensity = 2.15;
    }
  }

  public markTilesDirty(): void {
    this.tilesDirty = true;
  }

  public centerOnTile(tx: number, ty: number): void {
    this.camera.x = tx;
    this.camera.y = ty;
    this.updateOrthoCamera();
  }

  public panByScreenDelta(dxPx: number, dyPx: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewH = Math.max(1, rect.height);
    const worldPerPx = (this.frustumBase * 2) / this.camera.zoom / viewH;
    // Screen right in isometric (+X, -Z), Screen down in isometric (+X, +Z)
    const dRight = dxPx * worldPerPx;
    const dDown = dyPx * worldPerPx * 1.42;
    this.camera.x += (dRight + dDown) * 0.7071;
    this.camera.y += (-dRight + dDown) * 0.7071;
    this.clampCamera();
  }

  public triggerShake(intensity: number, duration = 0.45): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public clampCamera(): void {
    if (!this.mapDef) return;
    this.camera.x = Math.max(0, Math.min(this.mapWidth, this.camera.x));
    this.camera.y = Math.max(0, Math.min(this.mapHeight, this.camera.y));
  }

  private updateOrthoCamera(shakeX = 0, shakeZ = 0): void {
    const rect = this.canvas.getBoundingClientRect();
    const aspect = Math.max(0.2, rect.width / Math.max(1, rect.height));
    const halfH = this.frustumBase / this.camera.zoom;
    const halfW = halfH * aspect;

    this.orthoCam.left = -halfW;
    this.orthoCam.right = halfW;
    this.orthoCam.top = halfH;
    this.orthoCam.bottom = -halfH;
    this.orthoCam.updateProjectionMatrix();

    const tx = this.camera.x + shakeX;
    const tz = this.camera.y + shakeZ;
    // Classic RA2 Isometric camera elevation (45 deg azimuth, ~42 deg pitch)
    const dist = 42;
    this.orthoCam.position.set(tx + dist, dist * 0.96, tz + dist);
    this.orthoCam.lookAt(tx, 0, tz);
    this.orthoCam.updateMatrixWorld();

    // Follow camera with crisp directional shadow frustum!
    this.sunLight.position.set(tx + 22, 36, tz + 14);
    this.sunLight.target.position.set(tx, 0, tz);
    this.sunLight.target.updateMatrixWorld();
  }

  public screenToTile(clientX: number, clientY: number): { x: number; y: number } {
    this.updateOrthoCamera();
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.orthoCam);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.groundPlane, hit);
    return { x: hit.x, y: hit.z };
  }

  public tileToScreen(tx: number, ty: number, worldY = 0): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3(tx, worldY, ty).project(this.orthoCam);
    return {
      x: ((v.x + 1) / 2) * rect.width,
      y: ((1 - v.y) / 2) * rect.height,
    };
  }

  public getViewportCornerTiles(): Array<{ x: number; y: number }> {
    const rect = this.canvas.getBoundingClientRect();
    return [
      this.screenToTile(rect.left, rect.top),
      this.screenToTile(rect.right, rect.top),
      this.screenToTile(rect.right, rect.bottom),
      this.screenToTile(rect.left, rect.bottom),
    ];
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));

    this.glRenderer.setPixelRatio(dpr);
    this.glRenderer.setSize(w, h, false);

    const ow = Math.floor(w * dpr);
    const oh = Math.floor(h * dpr);
    if (this.overlayCanvas.width !== ow || this.overlayCanvas.height !== oh) {
      this.overlayCanvas.width = ow;
      this.overlayCanvas.height = oh;
    }
    this.octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ============================================================
  // MAIN 60 FPS RENDER FRAME
  // ============================================================
  public render(
    snapshot: StateSnapshot,
    localPlayerId: string,
    selectedUnitIds: Set<number>,
    selectedBuildingId: number | null,
    fogEnabled: boolean,
    dt: number
  ): void {
    if (!this.mapDef || !this.terrain3D) return;
    this.resize();

    // Screen shake decay
    let shakeX = 0;
    let shakeZ = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const s = (this.shakeIntensity * 0.04) * (this.shakeTime / 0.45);
      shakeX = (Math.random() - 0.5) * s;
      shakeZ = (Math.random() - 0.5) * s;
    }

    this.updateOrthoCamera(shakeX, shakeZ);

    const localPlayer = snapshot.players[localPlayerId];
    const showAll = !fogEnabled || Boolean(localPlayer?.spySatelliteActive) || Boolean(localPlayer?.shroudRevealed);

    // Refresh dynamic ore/gems/craters/bridges periodically or on delta
    if (this.tilesDirty || snapshot.tick % 30 === 0) {
      this.terrain3D.refreshDynamicTiles();
      this.tilesDirty = false;
    }
    this.terrain3D.updateWaterAndFog(snapshot.timeSec, fogEnabled, showAll, this.fogExplored, this.fogVisible);

    // Sync 3D scene entities
    this.syncBuildings(snapshot, selectedBuildingId, showAll, dt);
    this.syncUnits(snapshot, localPlayerId, selectedUnitIds, showAll, dt);
    this.syncProjectiles(snapshot.projectiles);
    this.syncCrates(snapshot.crates, snapshot.timeSec, showAll);
    this.syncRadiationZones(snapshot.radiationZones, snapshot.timeSec);
    this.syncEffects3D(snapshot.effects, snapshot.timeSec);
    this.syncPlacementGhost();

    // Render 3D WebGL scene!
    this.glRenderer.render(this.scene, this.orthoCam);

    // Render crisp 2D HUD overlay (health bars, stars, drag box, rally lines, floating popups, aim reticle)
    this.renderOverlay2D(snapshot, localPlayerId, selectedUnitIds, selectedBuildingId, showAll);
  }

  private syncBuildings(snapshot: StateSnapshot, selectedBuildingId: number | null, showAll: boolean, dt: number): void {
    const aliveIds = new Set<number>();

    for (const b of snapshot.buildings) {
      aliveIds.add(b.id);
      const owner = snapshot.players[b.garrisonOwnerId ?? b.ownerId];
      const color = owner ? owner.color : '#8a949e';
      const camp = owner?.camp;

      let inst = this.buildingInstances.get(b.id);
      if (!inst || inst.ownerColor !== color) {
        if (inst) this.scene.remove(inst.rig.root);
        const rig = createBuildingModel(b.defId, color, camp);
        const r = Math.max(b.width, b.height) * 0.58;
        const selRing = new THREE.Mesh(
          new THREE.RingGeometry(r * 0.92, r * 1.02, 4),
          new THREE.MeshBasicMaterial({ color: 0x76ff03, side: THREE.DoubleSide })
        );
        selRing.rotation.x = -Math.PI / 2;
        selRing.rotation.z = Math.PI / 4;
        selRing.position.y = 0.08;
        selRing.visible = false;
        rig.root.add(selRing);

        const ironShell = new THREE.Mesh(
          new THREE.SphereGeometry(r * 0.95, 14, 10),
          new THREE.MeshBasicMaterial({ color: 0xff1744, wireframe: true, transparent: true, opacity: 0.45 })
        );
        ironShell.position.y = 0.7;
        ironShell.visible = false;
        rig.root.add(ironShell);

        // Damaged fire/smoke plume node
        const smokeGroup = new THREE.Group();
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.28, 0.72, 7),
          new THREE.MeshBasicMaterial({ color: 0xff6d00 })
        );
        flame.position.set(0.2, 1.15, 0.15);
        smokeGroup.add(flame);
        const smoke = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.32, 0),
          new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.62 })
        );
        smoke.position.set(0.2, 1.72, 0.15);
        smokeGroup.add(smoke);
        smokeGroup.visible = false;
        rig.root.add(smokeGroup);

        inst = { rig, ownerColor: color, selRing, ironShell, smokeGroup };
        this.buildingInstances.set(b.id, inst);
        this.scene.add(rig.root);
      }

      const visible = this.isTileExplored(Math.floor(b.x), Math.floor(b.y), showAll);
      inst.rig.root.visible = visible;
      if (!visible) continue;

      inst.rig.root.position.set(b.x, 0, b.y);
      inst.rig.root.scale.set(1, Math.max(0.1, b.buildAnim), 1);
      inst.selRing.visible = selectedBuildingId === b.id;
      inst.ironShell.visible = b.ironCurtainTimer > 0;

      // Turret tracking
      if (inst.rig.turret) {
        inst.rig.turret.rotation.y = Math.PI / 2 - b.turretAngle;
      }
      // Animations (radar spin, crane swing, oil pumpjack, prism crystal hover)
      for (const sp of inst.rig.spinners) {
        sp.obj.rotation[sp.axis] += sp.speed * dt;
      }
      for (const rk of inst.rig.rockers) {
        rk.obj.rotation[rk.axis] = Math.sin(snapshot.timeSec * rk.speed + b.id) * rk.amp;
      }
      for (const pl of inst.rig.pulsers) {
        pl.obj.position.y = pl.baseY + Math.sin(snapshot.timeSec * pl.speed + b.id) * pl.amp;
      }
      if (inst.rig.garrisonFlags) {
        inst.rig.garrisonFlags.visible = b.garrisonedIds.length > 0;
      }

      // Damage fire & rising smoke
      const damaged = b.hp / b.maxHp < 0.55 && BUILDINGS[b.defId]?.techType !== 'ore_drill';
      inst.smokeGroup.visible = damaged;
      if (damaged) {
        inst.smokeGroup.children[0].scale.y = 0.8 + Math.sin(snapshot.timeSec * 18 + b.id) * 0.35;
        inst.smokeGroup.children[1].position.y = 1.5 + ((snapshot.timeSec * 1.4 + b.id) % 1) * 0.8;
      }
    }

    for (const [id, inst] of this.buildingInstances.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(inst.rig.root);
        this.buildingInstances.delete(id);
      }
    }
  }

  private syncUnits(
    snapshot: StateSnapshot,
    localPlayerId: string,
    selectedUnitIds: Set<number>,
    showAll: boolean,
    dt: number
  ): void {
    const aliveIds = new Set<number>();
    const localPlayer = snapshot.players[localPlayerId];

    for (const u of snapshot.units) {
      aliveIds.add(u.id);
      const def = UNITS[u.defId];
      if (!def) continue;

      const owner = snapshot.players[u.ownerId];
      const isViewerAlly =
        u.ownerId === localPlayerId ||
        Boolean(localPlayer && owner && owner.team > 0 && owner.team === localPlayer.team);

      // Stealth checks (Submarine submerged, fog of war)
      const submerged = def.abilities.includes('submerged') && u.fireFlash <= 0;
      const inSight = isViewerAlly || this.isTileVisible(Math.floor(u.x), Math.floor(u.y), showAll);
      const shouldShow = inSight && !(submerged && !isViewerAlly);

      const displayColor =
        u.disguisedAs && u.disguisedAs !== 'tree' && !isViewerAlly && localPlayer
          ? localPlayer.color
          : owner?.color ?? '#cfd8dc';

      let inst = this.unitInstances.get(u.id);
      if (!inst || inst.ownerColor !== displayColor) {
        if (inst) this.scene.remove(inst.rig.root);
        const rig = createUnitModel(u.defId, displayColor, this.mapDef!.theme);
        const rad = Math.max(0.42, def.radius * 1.25);
        const selRing = new THREE.Mesh(
          new THREE.RingGeometry(rad * 0.85, rad, 24),
          new THREE.MeshBasicMaterial({ color: 0x76ff03, side: THREE.DoubleSide })
        );
        selRing.rotation.x = -Math.PI / 2;
        selRing.position.y = 0.06;
        selRing.visible = false;
        rig.root.add(selRing);

        const ironShell = new THREE.Mesh(
          new THREE.SphereGeometry(rad * 0.95, 12, 10),
          new THREE.MeshBasicMaterial({ color: 0xff1744, wireframe: true, transparent: true, opacity: 0.55 })
        );
        ironShell.position.y = 0.45;
        ironShell.visible = false;
        rig.root.add(ironShell);

        inst = { rig, ownerColor: displayColor, selRing, ironShell, lastX: u.x, lastY: u.y, walkPhase: 0 };
        this.unitInstances.set(u.id, inst);
        this.scene.add(rig.root);
      }

      inst.rig.root.visible = shouldShow;
      if (!shouldShow) continue;

      // Smooth interpolation for silky 60fps movement even at 20Hz simulation!
      const lerpFactor = Math.min(1, dt * 16);
      inst.lastX += (u.x - inst.lastX) * lerpFactor;
      inst.lastY += (u.y - inst.lastY) * lerpFactor;

      const baseAlt = u.isAirborne ? (def.id === 'kirov' ? 2.8 : 2.1) + Math.sin(snapshot.timeSec * 3.2 + u.id) * 0.14 : def.isNaval ? -0.18 : 0.02;
      inst.rig.root.position.set(inst.lastX, 0, inst.lastY);
      inst.rig.body.position.y = baseAlt;

      // Heading & Independent Turret Rotation!
      const bodyRotY = Math.PI / 2 - u.angle;
      inst.rig.body.rotation.y = bodyRotY;
      if (inst.rig.turret) {
        const turretWorldY = Math.PI / 2 - u.turretAngle;
        inst.rig.turret.rotation.y = turretWorldY - bodyRotY;
      }

      // Infantry Walking Leg Stride!
      const speed = Math.hypot(u.vx, u.vy);
      if (inst.rig.leftLeg && inst.rig.rightLeg) {
        if (speed > 0.15 && !u.deployed) {
          inst.walkPhase += dt * 12;
          inst.rig.leftLeg.rotation.x = Math.sin(inst.walkPhase) * 0.55;
          inst.rig.rightLeg.rotation.x = -Math.sin(inst.walkPhase) * 0.55;
        } else {
          inst.rig.leftLeg.rotation.x = 0;
          inst.rig.rightLeg.rotation.x = 0;
        }
      }

      // Deployed Sandbag Bunker / Desolator Radiation Ring!
      if (inst.rig.deployedExtras) {
        inst.rig.deployedExtras.visible = u.deployed;
      }

      // Mirage Tank 3D Tree Camouflage!
      if (inst.rig.disguiseTree) {
        const disguised = u.disguisedAs === 'tree';
        inst.rig.disguiseTree.visible = disguised;
        inst.rig.body.visible = !disguised;
      }

      // Harvester Dynamic Ore Hopper Fill!
      if (inst.rig.oreFillMesh) {
        const cap = def.harvestCapacity ?? 30;
        const fill = Math.min(1, (u.cargoOre + u.cargoGems) / cap);
        inst.rig.oreFillMesh.visible = fill > 0.04;
        inst.rig.oreFillMesh.scale.y = Math.max(0.1, fill);
        (inst.rig.oreFillMesh.material as THREE.MeshStandardMaterial).color.setHex(
          u.cargoGems > u.cargoOre ? 0xe040fb : 0xffca28
        );
      }

      // Spinners & Propellers (Kirov, Hovercraft, Prism crystal, Destroyer radar, Miner scoop!)
      for (const sp of inst.rig.spinners) sp.obj.rotation[sp.axis] += sp.speed * dt;
      for (const pr of inst.rig.propellers) pr.rotation.z += 14 * dt;

      inst.selRing.visible = selectedUnitIds.has(u.id);
      inst.ironShell.visible = u.ironCurtainTimer > 0;
    }

    for (const [id, inst] of this.unitInstances.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(inst.rig.root);
        this.unitInstances.delete(id);
      }
    }
  }

  private syncProjectiles(projectiles: ProjectileEntity[]): void {
    const alive = new Set<number>();
    for (const p of projectiles) {
      alive.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        if (p.type === 'v3' || p.type === 'rocket') {
          const g = new THREE.Group();
          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(p.type === 'v3' ? 0.11 : 0.055, p.type === 'v3' ? 0.13 : 0.06, p.type === 'v3' ? 0.85 : 0.42, 8),
            new THREE.MeshStandardMaterial({ color: 0xf0f4f8, metalness: 0.3, roughness: 0.4 })
          );
          body.rotation.x = Math.PI / 2;
          g.add(body);
          const flame = new THREE.Mesh(
            new THREE.SphereGeometry(p.type === 'v3' ? 0.16 : 0.08, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xff6d00 })
          );
          flame.position.z = p.type === 'v3' ? -0.45 : -0.22;
          g.add(flame);
          mesh = g;
        } else {
          mesh = new THREE.Mesh(
            new THREE.SphereGeometry(p.type === 'bomb' ? 0.16 : p.type === 'shell' ? 0.11 : 0.065, 8, 8),
            new THREE.MeshBasicMaterial({ color: p.color })
          );
        }
        this.projectileMeshes.set(p.id, mesh);
        this.scene.add(mesh);
      }

      const arcY = 0.45 + Math.sin(p.progress * Math.PI) * p.arcHeight * 1.1;
      mesh.position.set(p.x, arcY, p.y);
      mesh.lookAt(p.targetX, Math.max(0.2, arcY - 0.15), p.targetY);
    }

    for (const [id, m] of this.projectileMeshes.entries()) {
      if (!alive.has(id)) {
        this.scene.remove(m);
        this.projectileMeshes.delete(id);
      }
    }
  }

  private syncCrates(crates: CrateEntity[], timeSec: number, showAll: boolean): void {
    const alive = new Set<number>();
    const p = textures.getPalette('#ffd54f');
    for (const c of crates) {
      alive.add(c.id);
      let g = this.crateMeshes.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const wood = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.56, 0.56),
          new THREE.MeshStandardMaterial({ color: 0xb8864b, map: textures.concreteTex, roughness: 0.78 })
        );
        wood.position.y = 0.28;
        wood.castShadow = true;
        g.add(wood);
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), p.brass);
        band.position.y = 0.28;
        g.add(band);
        this.crateMeshes.set(c.id, g);
        this.scene.add(g);
      }
      g.visible = this.isTileVisible(Math.floor(c.x), Math.floor(c.y), showAll);
      g.position.set(c.x, Math.sin(timeSec * 3.5 + c.id) * 0.08, c.y);
      g.rotation.y = timeSec * 0.8 + c.id;
    }
    for (const [id, g] of this.crateMeshes.entries()) {
      if (!alive.has(id)) {
        this.scene.remove(g);
        this.crateMeshes.delete(id);
      }
    }
  }

  private syncRadiationZones(zones: StateSnapshot['radiationZones'], timeSec: number): void {
    const alive = new Set<number>();
    for (const rz of zones) {
      alive.add(rz.id);
      let mesh = this.radMeshes.get(rz.id);
      if (!mesh) {
        const geo = new THREE.CircleGeometry(rz.radius, 24);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          color: 0x76ff03,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
        mesh = new THREE.Mesh(geo, mat);
        this.radMeshes.set(rz.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(rz.x, 0.08, rz.y);
      const pulse = 0.85 + Math.sin(timeSec * 5 + rz.id) * 0.15;
      (mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.42, (rz.ttl / rz.maxTtl) * 0.45) * pulse;
    }
    for (const [id, m] of this.radMeshes.entries()) {
      if (!alive.has(id)) {
        this.scene.remove(m);
        this.radMeshes.delete(id);
      }
    }
  }

  private syncEffects3D(effects: VisualEffect[], timeSec: number): void {
    // Rebuild lightweight transient VFX meshes cleanly each frame
    while (this.vfxGroup.children.length > 0) {
      this.vfxGroup.remove(this.vfxGroup.children[0]);
    }

    for (const fx of effects) {
      if (fx.kind === 'text_popup') continue;
      const t = Math.min(1, fx.age / Math.max(0.01, fx.duration));
      const alpha = Math.max(0, 1 - t);

      if ((fx.kind === 'prism_beam' || fx.kind === 'tesla_arc' || fx.kind === 'mind_link') && fx.x2 !== undefined && fx.y2 !== undefined) {
        const p1 = new THREE.Vector3(fx.x, 1.35, fx.y);
        const p2 = new THREE.Vector3(fx.x2, 0.55, fx.y2);
        if (fx.kind === 'tesla_arc') {
          const pts: THREE.Vector3[] = [];
          const segs = 8;
          for (let i = 0; i <= segs; i++) {
            const f = i / segs;
            const v = p1.clone().lerp(p2, f);
            if (i > 0 && i < segs) {
              v.x += Math.sin(fx.id * 11 + i * 7 + timeSec * 40) * 0.35;
              v.y += Math.cos(fx.id * 9 + i * 5 + timeSec * 40) * 0.32;
              v.z += Math.sin(fx.id * 5 + i * 13) * 0.35;
            }
            pts.push(v);
          }
          const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: fx.color ?? '#80d8ff', transparent: true, opacity: alpha })
          );
          this.vfxGroup.add(line);
        } else {
          // Volumetric glowing laser cylinder!
          const dist = p1.distanceTo(p2);
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06 * (fx.power ?? 1), 0.06 * (fx.power ?? 1), dist, 6),
            new THREE.MeshBasicMaterial({ color: fx.color ?? '#b3e5fc', transparent: true, opacity: alpha })
          );
          beam.position.copy(p1).lerp(p2, 0.5);
          beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
          this.vfxGroup.add(beam);
        }
      } else if (fx.kind === 'nuke_blast') {
        // EPIC 3D NUCLEAR MUSHROOM CLOUD + EXPANDING SHOCKWAVE RING!!
        const ringR = (fx.radius ?? 7) * (0.2 + t * 1.15);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(ringR, 0.28 * alpha + 0.06, 10, 32),
          new THREE.MeshBasicMaterial({ color: 0xffab00, transparent: true, opacity: alpha })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(fx.x, 0.35, fx.y);
        this.vfxGroup.add(ring);

        const stemH = 5.2 * Math.min(1, t * 1.7);
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.95, stemH, 12),
          new THREE.MeshBasicMaterial({ color: 0xff6d00, transparent: true, opacity: alpha * 0.85 })
        );
        stem.position.set(fx.x, stemH / 2, fx.y);
        this.vfxGroup.add(stem);

        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(2.4 * (0.4 + t * 0.75), 16, 12),
          new THREE.MeshBasicMaterial({ color: t < 0.35 ? 0xfff59d : 0xff5722, transparent: true, opacity: alpha * 0.92 })
        );
        cap.scale.set(1.25, 0.65, 1.25);
        cap.position.set(fx.x, stemH, fx.y);
        this.vfxGroup.add(cap);
      } else if (fx.kind === 'lightning_bolt') {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 10; i++) {
          const f = i / 10;
          pts.push(
            new THREE.Vector3(
              fx.x + (i < 10 ? Math.sin(fx.id * 7 + i * 9) * 0.65 : 0),
              (1 - f) * 10,
              fx.y + (i < 10 ? Math.cos(fx.id * 13 + i * 5) * 0.65 : 0)
            )
          );
        }
        this.vfxGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: 0xb3e5fc, transparent: true, opacity: alpha })
          )
        );
        const flash = new THREE.Mesh(
          new THREE.SphereGeometry(1.1 * (0.3 + t), 10, 10),
          new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: alpha * 0.65 })
        );
        flash.position.set(fx.x, 0.3, fx.y);
        this.vfxGroup.add(flash);
      } else if (fx.kind === 'lightning_storm') {
        const cloud = new THREE.Mesh(
          new THREE.SphereGeometry((fx.radius ?? 6) * 0.75, 16, 10),
          new THREE.MeshBasicMaterial({ color: 0x102038, transparent: true, opacity: Math.min(0.65, alpha * 1.4) })
        );
        cloud.scale.set(1.2, 0.25, 1.2);
        cloud.position.set(fx.x + Math.sin(timeSec * 2) * 0.4, 5.2, fx.y);
        this.vfxGroup.add(cloud);
      } else if (fx.kind === 'chrono_warp' || fx.kind === 'iron_curtain' || fx.kind === 'radar_ping') {
        const r = (fx.radius ?? 2) * (0.3 + t * 0.9);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.1, 8, 28),
          new THREE.MeshBasicMaterial({ color: fx.color ?? '#448aff', transparent: true, opacity: alpha })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(fx.x, 0.25, fx.y);
        this.vfxGroup.add(ring);
      } else {
        // 3D Fireball Explosions / Muzzle Flashes / Heal Sparks
        const maxR =
          fx.kind === 'explosion_large' || fx.kind === 'c4_blast'
            ? 1.5
            : fx.kind === 'explosion_med'
            ? 0.85
            : 0.42;
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(maxR * (0.25 + t * 0.8), 10, 8),
          new THREE.MeshBasicMaterial({
            color: fx.kind === 'heal_spark' ? 0x69f0ae : t < 0.35 ? 0xfff59d : 0xff6d00,
            transparent: true,
            opacity: alpha * 0.88,
          })
        );
        ball.position.set(fx.x, 0.42 + t * 0.35, fx.y);
        this.vfxGroup.add(ball);
      }
    }
  }

  private syncPlacementGhost(): void {
    const prev = this.placementPreview;
    if (!prev) {
      if (this.placementGroup.children.length > 0) {
        this.placementGroup.clear();
        this.lastPreviewKey = '';
      }
      return;
    }

    const def = BUILDINGS[prev.defId];
    if (!def) return;
    const key = `${prev.defId}_${prev.valid}`;
    if (key !== this.lastPreviewKey) {
      this.placementGroup.clear();
      this.lastPreviewKey = key;

      // Ground tile footprint grid
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(def.width - 0.06, 0.08, def.height - 0.06),
        new THREE.MeshBasicMaterial({
          color: prev.valid ? 0x69f0ae : 0xff1744,
          transparent: true,
          opacity: 0.45,
        })
      );
      pad.position.y = 0.06;
      this.placementGroup.add(pad);

      // Actual 3D holographic building preview!
      const ghost = createBuildingModel(prev.defId, prev.valid ? '#69f0ae' : '#ff1744').root;
      ghost.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.material = new THREE.MeshBasicMaterial({
            color: prev.valid ? 0x69f0ae : 0xff5252,
            transparent: true,
            opacity: 0.42,
            wireframe: false,
          });
        }
      });
      this.placementGroup.add(ghost);
    }

    this.placementGroup.position.set(prev.tileX + def.width / 2, 0.02, prev.tileY + def.height / 2);
  }

  private renderOverlay2D(
    snapshot: StateSnapshot,
    localPlayerId: string,
    selectedUnitIds: Set<number>,
    selectedBuildingId: number | null,
    showAll: boolean
  ): void {
    const ctx = this.octx;
    const rect = this.overlayCanvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);

    const localPlayer = snapshot.players[localPlayerId];

    // Building Health Bars, Rally Lines, Garrison Count & Repair Icon
    for (const b of snapshot.buildings) {
      if (!this.isTileExplored(Math.floor(b.x), Math.floor(b.y), showAll)) continue;
      const isSel = selectedBuildingId === b.id;
      const hpRatio = b.hp / b.maxHp;
      const sp = this.tileToScreen(b.x, b.y, 1.9);

      if ((isSel || hpRatio < 0.99) && BUILDINGS[b.defId]?.techType !== 'ore_drill') {
        this.drawHealthBar2D(ctx, sp.x, sp.y, Math.max(40, b.width * 20), hpRatio, b.veterancy);
      }
      if (b.garrisonedIds.length > 0) {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`🛡${b.garrisonedIds.length}`, sp.x, sp.y - 10);
      }
      if (b.repairing) {
        ctx.font = '15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔧', sp.x, sp.y - 12);
      }
      if (isSel && b.rallyX !== undefined && b.rallyY !== undefined) {
        const p1 = this.tileToScreen(b.x, b.y, 0.4);
        const p2 = this.tileToScreen(b.rallyX, b.rallyY, 0.1);
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Unit Health Bars, Veterancy Stars & Status Icons
    for (const u of snapshot.units) {
      const def = UNITS[u.defId];
      if (!def) continue;
      const owner = snapshot.players[u.ownerId];
      const isAlly = u.ownerId === localPlayerId || Boolean(localPlayer && owner && owner.team > 0 && owner.team === localPlayer.team);
      if (!isAlly && !this.isTileVisible(Math.floor(u.x), Math.floor(u.y), showAll)) continue;

      const isSel = selectedUnitIds.has(u.id);
      const hpRatio = u.hp / u.maxHp;
      if (!isSel && hpRatio >= 0.99 && u.veterancy === 0 && !u.terrorDroneInside && u.ivanBombTimer <= 0 && u.passengers.length === 0) {
        continue;
      }

      const hOff = u.isAirborne ? (def.id === 'kirov' ? 3.8 : 2.9) : def.category === 'infantry' ? 0.95 : 1.15;
      const sp = this.tileToScreen(u.x, u.y, hOff);
      this.drawHealthBar2D(ctx, sp.x, sp.y, Math.max(22, def.radius * 46), hpRatio, u.veterancy);

      if (u.passengers.length > 0) {
        ctx.fillStyle = '#80d8ff';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`👥${u.passengers.length}`, sp.x, sp.y - 10);
      }
      if (u.terrorDroneInside) {
        ctx.fillStyle = '#ff5252';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🕷', sp.x, sp.y - 10);
      }
      if (u.ivanBombTimer > 0) {
        ctx.fillStyle = '#ff9100';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`💣${u.ivanBombTimer.toFixed(1)}`, sp.x, sp.y - 12);
      }
    }

    // Floating Text Popups (+$1000, Veterancy, Crate rewards!)
    for (const fx of snapshot.effects) {
      if (fx.kind !== 'text_popup' || !fx.text) continue;
      const t = Math.min(1, fx.age / Math.max(0.01, fx.duration));
      const sp = this.tileToScreen(fx.x, fx.y, 1.2 + t * 1.4);
      ctx.save();
      ctx.globalAlpha = 1 - t * 0.85;
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(fx.text, sp.x + 1, sp.y + 1);
      ctx.fillStyle = fx.color ?? '#ffd700';
      ctx.fillText(fx.text, sp.x, sp.y);
      ctx.restore();
    }

    // Superweapon Targeting Reticle
    if (this.superweaponAim) {
      const aim = this.superweaponAim;
      const sp = this.tileToScreen(aim.hoverX, aim.hoverY, 0.1);
      const color = aim.type === 'nuke' ? '#76ff03' : aim.type === 'lightning' ? '#00e5ff' : aim.type === 'iron_curtain' ? '#ff1744' : '#448aff';
      const rPx = (aim.type === 'nuke' ? 7 : aim.type === 'lightning' ? 6 : 3.6) * 26 * this.camera.zoom;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, rPx, rPx * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Drag Box Selection
    if (this.dragBox) {
      const x = Math.min(this.dragBox.x1, this.dragBox.x2);
      const y = Math.min(this.dragBox.y1, this.dragBox.y2);
      const w = Math.abs(this.dragBox.x2 - this.dragBox.x1);
      const h = Math.abs(this.dragBox.y2 - this.dragBox.y1);
      ctx.fillStyle = 'rgba(105,240,174,0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#76ff03';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x, y, w, h);
    }
  }

  private drawHealthBar2D(
    ctx: CanvasRenderingContext2D,
    cx: number,
    y: number,
    w: number,
    ratio: number,
    veterancy: 0 | 1 | 2
  ): void {
    const r = Math.max(0, Math.min(1, ratio));
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(cx - w / 2 - 1, y - 1, w + 2, 5.5);
    ctx.fillStyle = r > 0.55 ? '#69f0ae' : r > 0.25 ? '#ffca28' : '#ff1744';
    ctx.fillRect(cx - w / 2, y, w * r, 3.5);
    if (veterancy > 0) {
      ctx.fillStyle = veterancy === 2 ? '#ff1744' : '#ffd700';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(veterancy === 2 ? '★★★' : '★', cx, y - 3);
    }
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
