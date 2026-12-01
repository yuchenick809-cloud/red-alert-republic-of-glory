import * as THREE from 'three';
import { BUILDINGS } from '../../shared/catalog';
import type { CampId } from '../../shared/types';
import { type MaterialPalette, textures } from './TextureFactory';

export interface BuildingModelRig {
  root: THREE.Group;
  turret?: THREE.Object3D;
  spinners: Array<{ obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }>;
  rockers: Array<{ obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; amp: number; speed: number }>;
  pulsers: Array<{ obj: THREE.Object3D; baseY: number; amp: number; speed: number }>;
  garrisonFlags?: THREE.Group;
}

// Helper utilities for crisp architectural modeling
function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function sphere(r: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 16): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function torus(r: number, tube: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = Math.PI / 2): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 24), mat);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  m.castShadow = true;
  return m;
}

function addFoundation(root: THREE.Group, w: number, d: number, p: MaterialPalette, height = 0.14): void {
  root.add(box(w * 0.96, height, d * 0.96, p.concreteDark, 0, height / 2, 0));
  root.add(box(w * 0.9, height * 0.5, d * 0.9, p.concrete, 0, height + height * 0.2, 0));
  // Corner steel bollards
  const hw = w * 0.44;
  const hd = d * 0.44;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      root.add(cyl(0.05, 0.06, height + 0.12, 6, p.steelDark, sx * hw, (height + 0.12) / 2, sz * hd));
    }
  }
}

function addStarCrest(root: THREE.Group, x: number, y: number, z: number, scale: number, p: MaterialPalette): void {
  const star = new THREE.Group();
  star.position.set(x, y, z);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const arm = box(0.06 * scale, 0.04 * scale, 0.24 * scale, p.yellowPaint, Math.sin(ang) * 0.08 * scale, 0, Math.cos(ang) * 0.08 * scale, 0, ang, 0);
    star.add(arm);
  }
  root.add(star);
}

function buildTrussCrane(p: MaterialPalette, scale = 1): THREE.Group {
  const crane = new THREE.Group();
  // Turntable mast
  crane.add(cyl(0.16 * scale, 0.2 * scale, 0.28 * scale, 10, p.steelDark, 0, 0.14 * scale, 0));
  crane.add(box(0.28 * scale, 0.26 * scale, 0.36 * scale, p.yellowPaint, 0, 0.35 * scale, -0.05 * scale));
  // Operator cab glass
  crane.add(box(0.14 * scale, 0.14 * scale, 0.18 * scale, p.glass, 0.13 * scale, 0.37 * scale, 0.08 * scale));
  // Counterweight block
  crane.add(box(0.26 * scale, 0.18 * scale, 0.22 * scale, p.concreteDark, 0, 0.34 * scale, -0.34 * scale));
  // Angled steel lattice jib boom
  const boom = new THREE.Group();
  boom.position.set(0, 0.44 * scale, 0.05 * scale);
  boom.rotation.x = -0.45;
  for (const sx of [-0.07, 0.07]) {
    boom.add(box(0.03 * scale, 0.03 * scale, 1.35 * scale, p.yellowPaint, sx * scale, 0.04 * scale, 0.65 * scale));
    boom.add(box(0.03 * scale, 0.03 * scale, 1.35 * scale, p.yellowPaint, sx * scale, -0.04 * scale, 0.65 * scale));
  }
  for (let i = 0; i < 6; i++) {
    boom.add(box(0.16 * scale, 0.09 * scale, 0.025 * scale, p.steelDark, 0, 0, (0.12 + i * 0.22) * scale));
  }
  crane.add(boom);
  // Hanging cable + hook
  crane.add(cyl(0.012 * scale, 0.012 * scale, 0.58 * scale, 5, p.gunmetal, 0, 0.72 * scale, 1.15 * scale));
  crane.add(box(0.1 * scale, 0.12 * scale, 0.1 * scale, p.hazard, 0, 0.42 * scale, 1.15 * scale));
  return crane;
}

export function createBuildingModel(defId: string, houseColorHex: string, campHint?: CampId): BuildingModelRig {
  const p = textures.getPalette(houseColorHex);
  const def = BUILDINGS[defId];
  const w = def?.width ?? 2;
  const d = def?.height ?? 2;
  const root = new THREE.Group();
  const rig: BuildingModelRig = { root, spinners: [], rockers: [], pulsers: [] };

  switch (defId) {
    // ============================================================
    // 1-3. CONSTRUCTION YARDS (CHINA / ALLIED / SOVIET)
    // ============================================================
    case 'conyard_china': {
      addFoundation(root, w, d, p, 0.16);
      // Main Chinese armored command wing
      root.add(box(1.55, 0.72, 1.25, p.steelMid, -0.42, 0.54, -0.42));
      root.add(box(1.62, 0.14, 1.32, p.factionArmor, -0.42, 0.94, -0.42));
      root.add(box(0.95, 0.28, 0.78, p.factionArmor, -0.42, 1.12, -0.42));
      addStarCrest(root, -0.42, 1.28, -0.42, 1.5, p);
      // Reinforced glass command bridge windows
      root.add(box(1.05, 0.18, 0.06, p.glassCyan, -0.42, 0.72, 0.21));
      // Hazard-striped heavy fabrication bay
      root.add(box(1.22, 0.48, 1.05, p.steelDark, 0.55, 0.42, 0.55));
      root.add(box(1.26, 0.12, 1.08, p.hazard, 0.55, 0.18, 0.55));
      root.add(box(0.9, 0.08, 0.8, p.steelLight, 0.55, 0.68, 0.55));
      // Exhaust pipes & twin comms masts
      for (let i = 0; i < 3; i++) {
        root.add(cyl(0.06, 0.07, 0.75, 8, p.steelLight, -1.05, 0.58, -0.8 + i * 0.35));
      }
      root.add(cyl(0.025, 0.04, 0.9, 6, p.steelLight, -0.9, 1.45, -0.9));
      root.add(sphere(0.055, p.glowRed, -0.9, 1.92, -0.9, 8));
      // Swinging yellow industrial gantry crane!
      const crane = buildTrussCrane(p, 1.05);
      crane.position.set(0.45, 0.68, -0.42);
      root.add(crane);
      rig.rockers.push({ obj: crane, axis: 'y', amp: 0.55, speed: 0.65 });
      break;
    }

    case 'conyard_allied': {
      addFoundation(root, w, d, p, 0.16);
      // Sleek Allied angled steel assembly hall
      root.add(box(1.65, 0.62, 1.35, p.steelLight, -0.35, 0.5, -0.38));
      root.add(box(1.45, 0.24, 1.05, p.factionArmor, -0.35, 0.92, -0.38));
      // Blue-tinted observation dome & side turbine vents
      root.add(box(1.15, 0.18, 0.08, p.glassCyan, -0.35, 0.65, 0.31));
      root.add(cyl(0.32, 0.38, 0.26, 12, p.steelMid, -0.78, 1.12, -0.62));
      // Construction assembly platform with hazard rim
      root.add(box(1.25, 0.24, 1.15, p.hazard, 0.58, 0.3, 0.55));
      root.add(box(1.08, 0.16, 0.98, p.steelMid, 0.58, 0.44, 0.55));
      // Allied hydraulic crane
      const crane = buildTrussCrane(p, 0.98);
      crane.position.set(0.55, 0.52, -0.48);
      root.add(crane);
      rig.rockers.push({ obj: crane, axis: 'y', amp: 0.6, speed: 0.75 });
      break;
    }

    case 'conyard_soviet': {
      addFoundation(root, w, d, p, 0.18);
      // Brutalist Soviet concrete & riveted red iron fortress
      root.add(box(1.75, 0.76, 1.4, p.concreteDark, -0.32, 0.58, -0.35));
      const dome = sphere(0.62, p.factionArmor, -0.35, 0.95, -0.35, 16);
      dome.scale.set(1.1, 0.62, 1.0);
      root.add(dome);
      addStarCrest(root, -0.35, 1.34, -0.35, 1.3, p);
      // Heavy industrial smokestacks
      for (const zOff of [-0.7, -0.25]) {
        root.add(cyl(0.1, 0.13, 1.15, 10, p.steelDark, -1.1, 0.85, zOff));
      }
      // Heavy riveted bay & hazard bumper
      root.add(box(1.3, 0.44, 1.1, p.steelDark, 0.58, 0.42, 0.58));
      root.add(box(1.34, 0.12, 1.14, p.hazard, 0.58, 0.22, 0.58));
      const crane = buildTrussCrane(p, 1.08);
      crane.position.set(0.58, 0.64, -0.48);
      root.add(crane);
      rig.rockers.push({ obj: crane, axis: 'y', amp: 0.5, speed: 0.55 });
      break;
    }

    // ============================================================
    // 4-7. POWER PLANTS & NUCLEAR REACTOR
    // ============================================================
    case 'power_china': {
      addFoundation(root, w, d, p, 0.14);
      // Central turbine hall
      root.add(box(1.25, 0.52, 0.82, p.steelMid, 0, 0.44, 0.35));
      root.add(box(1.15, 0.12, 0.72, p.factionArmor, 0, 0.74, 0.35));
      // Twin hyperboloid cooling towers!
      for (const sx of [-0.45, 0.45]) {
        root.add(cyl(0.26, 0.36, 0.55, 14, p.concrete, sx, 0.46, -0.34));
        root.add(cyl(0.32, 0.26, 0.45, 14, p.concrete, sx, 0.94, -0.34));
        root.add(torus(0.31, 0.04, p.factionArmor, sx, 1.15, -0.34));
        root.add(cyl(0.24, 0.24, 0.05, 12, p.glowCyan, sx, 1.12, -0.34));
      }
      // High-voltage transformer insulators
      for (let i = -1; i <= 1; i++) {
        root.add(cyl(0.05, 0.06, 0.36, 8, p.copper, i * 0.32, 0.88, 0.35));
      }
      break;
    }

    case 'power_allied': {
      addFoundation(root, w, d, p, 0.14);
      // Classic RA2 twin ribbed blue/steel turbine drums!
      for (const sx of [-0.42, 0.42]) {
        const drum = cyl(0.34, 0.34, 1.25, 16, p.steelLight, sx, 0.54, -0.05, Math.PI / 2, 0, 0);
        root.add(drum);
        for (const zOff of [-0.4, 0, 0.4]) {
          root.add(torus(0.36, 0.045, p.factionArmor, sx, 0.54, zOff, 0));
        }
        root.add(cyl(0.16, 0.16, 1.3, 12, p.glowCyan, sx, 0.54, -0.05, Math.PI / 2, 0, 0));
      }
      // Elevated control bridge
      root.add(box(1.3, 0.28, 0.4, p.steelDark, 0, 0.95, -0.2));
      root.add(box(0.8, 0.14, 0.44, p.glassCyan, 0, 0.98, -0.2));
      break;
    }

    case 'power_soviet': {
      addFoundation(root, w, d, p, 0.14);
      // Iconic Soviet Tesla Reactor containment core!
      root.add(cyl(0.78, 0.86, 0.28, 8, p.steelDark, 0, 0.28, 0));
      root.add(cyl(0.46, 0.52, 0.72, 16, p.glassCyan, 0, 0.76, 0));
      const core = cyl(0.24, 0.24, 0.68, 12, p.glowRed, 0, 0.76, 0);
      root.add(core);
      // Three copper induction rings + outer vertical struts
      for (const ry of [0.56, 0.8, 1.04]) {
        root.add(torus(0.54, 0.045, p.copper, 0, ry, 0));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        root.add(box(0.12, 0.95, 0.12, p.factionArmor, Math.cos(a) * 0.62, 0.72, Math.sin(a) * 0.62));
      }
      root.add(sphere(0.22, p.steelLight, 0, 1.24, 0, 12));
      break;
    }

    case 'nuclear_reactor': {
      addFoundation(root, w, d, p, 0.18);
      // Giant central concrete containment dome
      root.add(cyl(0.75, 0.84, 0.68, 18, p.concrete, -0.35, 0.54, 0.25));
      const dome = sphere(0.75, p.concreteDark, -0.35, 0.88, 0.25, 18);
      dome.scale.set(1, 0.72, 1);
      root.add(dome);
      // Glowing green nuclear Cherenkov ring!
      root.add(torus(0.78, 0.06, p.glowGreen, -0.35, 0.85, 0.25));
      // Two monumental cooling towers
      for (const [cx, cz] of [[0.78, -0.58], [-0.55, -0.82]]) {
        root.add(cyl(0.38, 0.54, 0.85, 16, p.concrete, cx, 0.62, cz));
        root.add(cyl(0.46, 0.38, 0.68, 16, p.concrete, cx, 1.38, cz));
        root.add(torus(0.45, 0.055, p.factionArmor, cx, 1.72, cz));
        root.add(cyl(0.36, 0.36, 0.08, 14, p.glowGreen, cx, 1.66, cz));
      }
      // Heavy reactor coolant pipes
      root.add(cyl(0.12, 0.12, 1.3, 10, p.steelLight, 0.28, 0.62, -0.15, 0, 0, Math.PI / 2));
      root.add(box(0.85, 0.45, 0.65, p.hazard, 0.72, 0.42, 0.72));
      break;
    }

    // ============================================================
    // 8. ORE REFINERY
    // ============================================================
    case 'refinery': {
      addFoundation(root, w, d, p, 0.14);
      // Sloped miner unloading ramp + hazard dock bay
      root.add(box(1.15, 0.14, 1.35, p.hazard, 0.75, 0.22, 0.1));
      root.add(box(0.95, 0.18, 1.12, p.steelDark, 0.75, 0.26, 0.1));
      // Giant ore crusher hopper
      root.add(box(0.9, 0.7, 1.2, p.factionArmor, 0.15, 0.58, -0.12));
      root.add(box(0.72, 0.25, 0.9, p.glowAmber, 0.15, 0.96, -0.12));
      // Smelting silos & rotating rotary kiln drum!
      const kiln = cyl(0.32, 0.32, 1.25, 14, p.steelMid, -0.68, 0.65, 0.25, 0, 0, Math.PI / 2);
      root.add(kiln);
      rig.spinners.push({ obj: kiln, axis: 'x', speed: 1.4 });
      root.add(cyl(0.34, 0.38, 1.15, 14, p.steelLight, -0.92, 0.74, -0.45));
      root.add(cyl(0.14, 0.18, 1.48, 10, p.steelDark, -0.32, 0.96, -0.58));
      root.add(torus(0.16, 0.035, p.glowAmber, -0.32, 1.65, -0.58));
      break;
    }

    // ============================================================
    // 9. BARRACKS (CAMP-DISTINCT: CHINA / ALLIED / SOVIET!)
    // ============================================================
    case 'barracks': {
      addFoundation(root, w, d, p, 0.14);
      if (campHint === 'soviets') {
        // Iconic Soviet Giant Armored Helmet Barracks!
        root.add(box(1.5, 0.58, 1.4, p.concreteDark, 0, 0.45, 0));
        const helmet = sphere(0.66, p.factionArmor, 0, 0.78, -0.05, 16);
        helmet.scale.set(1.12, 0.82, 1.05);
        root.add(helmet);
        root.add(box(0.7, 0.42, 0.14, p.gunmetal, 0, 0.38, 0.7));
        addStarCrest(root, 0, 1.32, 0.18, 1.35, p);
      } else if (campHint === 'allies') {
        // Iconic Allied Armored Quonset Drill Barracks
        root.add(box(1.55, 0.54, 1.35, p.steelLight, 0, 0.42, 0));
        const arch = cyl(0.55, 0.55, 1.48, 14, p.factionArmor, 0, 0.68, 0, 0, 0, Math.PI / 2);
        arch.scale.set(1, 1, 0.85);
        root.add(arch);
        root.add(box(0.55, 0.42, 0.14, p.glassCyan, 0, 0.38, 0.66));
        root.add(cyl(0.03, 0.04, 0.85, 6, p.steelLight, 0.65, 0.95, -0.5));
      } else {
        // China PLA Fortified Garrison Barracks with Red Star Archway & Watchtower!
        root.add(box(1.56, 0.62, 1.32, p.concrete, 0, 0.46, -0.06));
        root.add(box(1.62, 0.14, 1.38, p.factionArmor, 0, 0.82, -0.06));
        // Front ceremonial red-star entrance arch
        root.add(box(0.74, 0.46, 0.24, p.factionDark, 0, 0.4, 0.64));
        root.add(box(0.46, 0.36, 0.26, p.gunmetal, 0, 0.34, 0.65));
        addStarCrest(root, 0, 0.94, 0.38, 1.25, p);
        // Corner watchtower
        root.add(box(0.46, 0.55, 0.46, p.steelMid, -0.55, 1.1, -0.45));
        root.add(box(0.52, 0.12, 0.52, p.glassCyan, -0.55, 1.24, -0.45));
      }
      break;
    }

    // ============================================================
    // 10. WAR FACTORY
    // ============================================================
    case 'warfactory': {
      addFoundation(root, w, d, p, 0.14);
      // Massive vaulted armored vehicle hangar
      root.add(box(2.45, 0.78, 1.65, p.steelMid, 0, 0.56, 0));
      // Ribbed arched hangar roof trusses
      for (let i = -2; i <= 2; i++) {
        root.add(box(0.16, 0.28, 1.72, p.factionArmor, i * 0.54, 1.02, 0));
      }
      root.add(box(2.25, 0.16, 1.42, p.steelLight, 0, 1.0, 0));
      // Recessed wide armored vehicle rollout door + hazard lintel
      root.add(box(0.12, 0.64, 1.15, p.gunmetal, 1.22, 0.48, 0));
      root.add(box(0.22, 0.12, 1.25, p.hazard, 1.24, 0.84, 0));
      // Interior bay light glow strip
      root.add(box(0.08, 0.08, 0.96, p.glowAmber, 1.24, 0.74, 0));
      // Rooftop comms tower + twin ventilation fans
      root.add(cyl(0.24, 0.28, 0.18, 12, p.steelDark, -0.75, 1.14, -0.35));
      root.add(cyl(0.24, 0.28, 0.18, 12, p.steelDark, -0.75, 1.14, 0.35));
      break;
    }

    // ============================================================
    // 11. NAVAL SHIPYARD
    // ============================================================
    case 'shipyard': {
      // Floating U-shaped steel drydock pier
      root.add(box(2.7, 0.22, 0.62, p.steelMid, 0, 0.12, -1.0));
      root.add(box(2.7, 0.22, 0.62, p.steelMid, 0, 0.12, 1.0));
      root.add(box(0.75, 0.26, 2.6, p.steelDark, -1.0, 0.16, 0));
      // Hazard deck edging
      root.add(box(2.6, 0.06, 0.12, p.hazard, 0, 0.24, -0.72));
      root.add(box(2.6, 0.06, 0.12, p.hazard, 0, 0.24, 0.72));
      // Drydock control building
      root.add(box(0.68, 0.75, 1.25, p.factionArmor, -0.95, 0.65, 0));
      root.add(box(0.32, 0.24, 0.85, p.glassCyan, -0.62, 0.86, 0));
      // Twin shipyard gantry cranes
      const c1 = buildTrussCrane(p, 0.85);
      c1.position.set(0.35, 0.24, -1.0);
      root.add(c1);
      rig.rockers.push({ obj: c1, axis: 'y', amp: 0.45, speed: 0.5 });
      const c2 = buildTrussCrane(p, 0.85);
      c2.position.set(0.35, 0.24, 1.0);
      c2.rotation.y = Math.PI;
      root.add(c2);
      rig.rockers.push({ obj: c2, axis: 'y', amp: 0.45, speed: 0.55 });
      break;
    }

    // ============================================================
    // 12-13. AIRFORCE COMMAND HQ & SOVIET RADAR TOWER
    // ============================================================
    case 'airforce_hq': {
      addFoundation(root, w, d, p, 0.12);
      // Helipad / Jet tarmac pad on right side
      const padMat = new THREE.MeshStandardMaterial({ map: textures.helipadTex, roughness: 0.78 });
      root.add(box(1.38, 0.08, 1.48, padMat, 0.58, 0.19, 0));
      // Multi-story glass air traffic control tower
      root.add(box(1.02, 0.88, 1.35, p.steelLight, -0.72, 0.58, 0));
      root.add(box(0.82, 0.45, 0.82, p.factionArmor, -0.72, 1.22, -0.15));
      root.add(box(0.88, 0.24, 0.88, p.glassCyan, -0.72, 1.28, -0.15));
      // Continuously spinning parabolic radar dish!
      const dishWrap = new THREE.Group();
      dishWrap.position.set(-0.72, 1.66, -0.15);
      dishWrap.add(cyl(0.06, 0.08, 0.34, 8, p.steelDark, 0, -0.14, 0));
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
        p.whitePaint
      );
      dish.rotation.x = Math.PI * 0.65;
      dish.castShadow = true;
      dishWrap.add(dish);
      dishWrap.add(cyl(0.02, 0.02, 0.42, 6, p.steelDark, 0, 0.06, 0.25, Math.PI * 0.35, 0, 0));
      dishWrap.add(sphere(0.06, p.glowCyan, 0, 0.14, 0.42, 8));
      root.add(dishWrap);
      rig.spinners.push({ obj: dishWrap, axis: 'y', speed: 1.6 });
      break;
    }

    case 'radar_soviet': {
      addFoundation(root, w, d, p, 0.16);
      root.add(cyl(0.72, 0.86, 0.64, 8, p.concreteDark, 0, 0.48, 0));
      root.add(cyl(0.56, 0.62, 0.26, 8, p.factionArmor, 0, 0.92, 0));
      // Large rotating Soviet tracking dish
      const dishWrap = new THREE.Group();
      dishWrap.position.set(0, 1.38, 0);
      dishWrap.add(cyl(0.12, 0.16, 0.4, 8, p.steelDark, 0, -0.18, 0));
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.68, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
        p.steelLight
      );
      dish.rotation.x = Math.PI * 0.62;
      dish.castShadow = true;
      dishWrap.add(dish);
      dishWrap.add(sphere(0.09, p.glowRed, 0, 0.12, 0.56, 8));
      root.add(dishWrap);
      rig.spinners.push({ obj: dishWrap, axis: 'y', speed: 1.25 });
      break;
    }

    // ============================================================
    // 14-19. TECH & SUPPORT STRUCTURES
    // ============================================================
    case 'service_depot': {
      addFoundation(root, w, d, p, 0.12);
      // Square hydraulic repair turntable with yellow hazard rim
      root.add(box(1.58, 0.1, 1.58, p.hazard, 0, 0.18, 0));
      root.add(cyl(0.64, 0.68, 0.12, 16, p.steelMid, 0, 0.22, 0));
      // Corner welding robot arms!
      for (const [ax, az] of [[-0.68, -0.68], [0.68, -0.68]]) {
        const arm = new THREE.Group();
        arm.position.set(ax, 0.26, az);
        arm.add(cyl(0.08, 0.1, 0.48, 8, p.yellowPaint, 0, 0.24, 0));
        arm.add(box(0.1, 0.09, 0.55, p.steelLight, 0, 0.48, 0.24));
        arm.add(sphere(0.055, p.glowCyan, 0, 0.48, 0.52, 8));
        root.add(arm);
        rig.rockers.push({ obj: arm, axis: 'y', amp: 0.4, speed: 2.2 });
      }
      root.add(box(0.55, 0.42, 0.35, p.factionArmor, 0, 0.38, -0.72));
      break;
    }

    case 'battle_lab': {
      addFoundation(root, w, d, p, 0.16);
      // High-tech 3-tier scientific research citadel
      root.add(box(1.58, 0.52, 1.58, p.steelLight, 0, 0.42, 0));
      root.add(box(1.18, 0.48, 1.18, p.factionArmor, 0, 0.9, 0));
      root.add(box(1.24, 0.22, 1.24, p.glassCyan, 0, 0.92, 0));
      // Glowing rooftop research atrium + twin energy orbs
      const dome = sphere(0.46, p.glassCyan, 0, 1.24, 0, 16);
      root.add(dome);
      const orbRing = new THREE.Group();
      orbRing.position.set(0, 1.38, 0);
      orbRing.add(torus(0.58, 0.035, p.glowCyan, 0, 0, 0));
      orbRing.add(sphere(0.1, p.glowBlue, 0.58, 0, 0, 10));
      orbRing.add(sphere(0.1, p.glowBlue, -0.58, 0, 0, 10));
      root.add(orbRing);
      rig.spinners.push({ obj: orbRing, axis: 'y', speed: 1.5 });
      break;
    }

    case 'ore_purifier': {
      addFoundation(root, w, d, p, 0.16);
      root.add(box(1.48, 0.62, 1.42, p.steelMid, 0, 0.46, 0));
      // Molten gold furnace glass core + twin gold storage silos
      root.add(cyl(0.42, 0.48, 0.95, 14, p.factionArmor, -0.32, 0.92, 0));
      root.add(cyl(0.32, 0.32, 0.72, 14, p.glowAmber, -0.32, 0.95, 0));
      root.add(cyl(0.28, 0.28, 1.15, 12, p.brass, 0.48, 0.76, -0.35));
      root.add(cyl(0.28, 0.28, 1.15, 12, p.brass, 0.48, 0.76, 0.35));
      break;
    }

    case 'cloning_vats': {
      addFoundation(root, w, d, p, 0.16);
      root.add(box(1.56, 0.38, 1.48, p.steelDark, 0, 0.34, 0));
      // Iconic twin translucent green-purple liquid cloning cylinders!
      for (const sx of [-0.42, 0.42]) {
        root.add(cyl(0.34, 0.36, 0.14, 14, p.factionArmor, sx, 0.58, 0));
        root.add(cyl(0.3, 0.3, 0.92, 16, p.glassCyan, sx, 1.1, 0));
        root.add(cyl(0.14, 0.12, 0.64, 10, p.glowPurple, sx, 1.08, 0));
        root.add(cyl(0.36, 0.34, 0.16, 14, p.steelMid, sx, 1.62, 0));
      }
      // Overhead neural conduit bridge
      root.add(box(1.0, 0.12, 0.18, p.copper, 0, 1.68, 0));
      break;
    }

    case 'industrial_plant': {
      addFoundation(root, w, d, p, 0.16);
      // Heavy sawtooth-roof industrial factory + triple blast chimneys
      root.add(box(2.48, 0.72, 1.56, p.steelDark, 0, 0.52, 0));
      for (let i = -1; i <= 1; i++) {
        root.add(box(0.68, 0.28, 1.48, p.factionArmor, i * 0.78, 0.98, 0, 0, 0, 0.24));
        root.add(cyl(0.11, 0.14, 1.38, 10, p.steelLight, i * 0.65, 1.18, -0.58));
      }
      root.add(box(2.5, 0.12, 0.24, p.hazard, 0, 0.24, 0.78));
      break;
    }

    case 'spy_satellite': {
      addFoundation(root, w, d, p, 0.16);
      root.add(box(1.5, 0.46, 1.5, p.steelLight, 0, 0.38, 0));
      root.add(box(1.12, 0.24, 1.12, p.factionArmor, 0, 0.72, 0));
      // Twin skyward-pointing orbital telemetry dishes + laser beam
      for (const sx of [-0.36, 0.36]) {
        const dWrap = new THREE.Group();
        dWrap.position.set(sx, 1.08, 0);
        const dish = new THREE.Mesh(
          new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
          p.whitePaint
        );
        dish.rotation.x = Math.PI;
        dWrap.add(dish);
        dWrap.add(cyl(0.02, 0.02, 0.55, 6, p.glowCyan, 0, 0.26, 0));
        root.add(dWrap);
        rig.rockers.push({ obj: dWrap, axis: 'x', amp: 0.25, speed: 0.9 });
      }
      break;
    }

    // ============================================================
    // 20-28. DEFENSIVE STRUCTURES (EVERY SINGLE ONE UNIQUE!)
    // ============================================================
    case 'wall': {
      // Concrete anti-tank fortified wall with angled dragon-teeth ribs
      root.add(box(0.96, 0.46, 0.96, p.concrete, 0, 0.23, 0));
      root.add(box(0.98, 0.12, 0.98, p.steelDark, 0, 0.48, 0));
      root.add(box(0.22, 0.56, 1.0, p.concreteDark, -0.28, 0.28, 0));
      root.add(box(0.22, 0.56, 1.0, p.concreteDark, 0.28, 0.28, 0));
      break;
    }

    case 'pillbox': {
      // Authentic sandbag-ringed reinforced concrete bunker + rotating twin MG!
      root.add(cyl(0.46, 0.52, 0.22, 10, p.sandbag, 0, 0.11, 0));
      root.add(cyl(0.38, 0.44, 0.36, 8, p.concrete, 0, 0.34, 0));
      root.add(cyl(0.32, 0.36, 0.1, 8, p.factionArmor, 0, 0.56, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.42, 0);
      turret.add(box(0.24, 0.16, 0.28, p.gunmetal, 0, 0, 0.1));
      turret.add(cyl(0.025, 0.025, 0.45, 6, p.gunmetal, -0.05, 0, 0.34, Math.PI / 2, 0, 0));
      turret.add(cyl(0.025, 0.025, 0.45, 6, p.gunmetal, 0.05, 0, 0.34, Math.PI / 2, 0, 0));
      root.add(turret);
      rig.turret = turret;
      break;
    }

    case 'sentry_gun': {
      // Soviet armored pedestal + dual heavy rotary autocannon turret!
      root.add(cyl(0.42, 0.5, 0.32, 8, p.steelDark, 0, 0.16, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.46, 0);
      turret.add(box(0.4, 0.28, 0.44, p.factionArmor, 0, 0, 0));
      turret.add(cyl(0.09, 0.09, 0.26, 8, p.brass, -0.24, 0, 0, 0, 0, Math.PI / 2));
      turret.add(cyl(0.032, 0.036, 0.58, 8, p.gunmetal, -0.08, 0.02, 0.38, Math.PI / 2, 0, 0));
      turret.add(cyl(0.032, 0.036, 0.58, 8, p.gunmetal, 0.08, 0.02, 0.38, Math.PI / 2, 0, 0));
      root.add(turret);
      rig.turret = turret;
      break;
    }

    case 'patriot': {
      // Quad-cell Patriot SAM missile battery angled skyward!
      root.add(box(0.86, 0.16, 0.86, p.concreteDark, 0, 0.08, 0));
      root.add(cyl(0.28, 0.36, 0.28, 10, p.steelMid, 0, 0.28, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.52, 0);
      const rack = new THREE.Group();
      rack.rotation.x = -0.52;
      rack.add(box(0.46, 0.38, 0.62, p.factionArmor, 0, 0.12, 0));
      // 4 visible Patriot missile tubes with white/red tips
      for (const mx of [-0.11, 0.11]) {
        for (const my of [0.04, 0.22]) {
          rack.add(cyl(0.055, 0.055, 0.68, 8, p.whitePaint, mx, my, 0.05, Math.PI / 2, 0, 0));
          rack.add(cyl(0.01, 0.055, 0.14, 8, p.redAlert, mx, my, 0.44, Math.PI / 2, 0, 0));
        }
      }
      turret.add(rack);
      root.add(turret);
      rig.turret = turret;
      break;
    }

    case 'flak_cannon': {
      // Heavy Soviet dual-barrel AA flak battery!
      root.add(cyl(0.46, 0.54, 0.28, 10, p.concreteDark, 0, 0.14, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.44, 0);
      turret.add(cyl(0.32, 0.36, 0.26, 10, p.factionArmor, 0, 0, 0));
      const guns = new THREE.Group();
      guns.rotation.x = -0.58;
      guns.add(cyl(0.04, 0.055, 0.78, 8, p.gunmetal, -0.1, 0.1, 0.34, Math.PI / 2, 0, 0));
      guns.add(cyl(0.04, 0.055, 0.78, 8, p.gunmetal, 0.1, 0.1, 0.34, Math.PI / 2, 0, 0));
      turret.add(guns);
      root.add(turret);
      rig.turret = turret;
      break;
    }

    case 'prism_tower': {
      // ICONIC ALLIED PRISM TOWER: sleek futuristic white tri-buttress spire + levitating glowing prism crystal!
      root.add(cyl(0.46, 0.54, 0.22, 6, p.concreteDark, 0, 0.11, 0));
      root.add(cyl(0.22, 0.36, 1.05, 6, p.whitePaint, 0, 0.7, 0));
      // 3 sleek faction-colored exterior buttress fins
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        root.add(box(0.09, 1.15, 0.28, p.factionArmor, Math.sin(a) * 0.26, 0.72, Math.cos(a) * 0.26, 0, a, 0));
      }
      // Rotating mirror collar
      const collar = new THREE.Group();
      collar.position.set(0, 1.38, 0);
      collar.add(torus(0.28, 0.04, p.steelLight, 0, 0, 0));
      collar.add(box(0.56, 0.08, 0.08, p.factionArmor, 0, 0, 0));
      root.add(collar);
      rig.spinners.push({ obj: collar, axis: 'y', speed: 1.8 });
      // Floating multifaceted glowing crystal prism!
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), p.glowCyan);
      crystal.scale.set(0.85, 1.55, 0.85);
      crystal.position.set(0, 1.66, 0);
      root.add(crystal);
      rig.spinners.push({ obj: crystal, axis: 'y', speed: -2.2 });
      rig.pulsers.push({ obj: crystal, baseY: 1.66, amp: 0.07, speed: 3.0 });
      break;
    }

    case 'tesla_coil': {
      // ICONIC SOVIET TESLA COIL: heavy armored base + concentric copper induction coils + chrome HV top sphere!
      root.add(cyl(0.48, 0.56, 0.24, 8, p.steelDark, 0, 0.12, 0));
      root.add(cyl(0.14, 0.24, 1.35, 12, p.steelMid, 0, 0.85, 0));
      // 3 vertical armored steel struts
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        root.add(cyl(0.04, 0.055, 1.25, 6, p.factionArmor, Math.cos(a) * 0.3, 0.78, Math.sin(a) * 0.3));
      }
      // 4 stacked copper/electric high-voltage coils!
      const rings = [
        { y: 0.56, r: 0.38 },
        { y: 0.84, r: 0.33 },
        { y: 1.12, r: 0.27 },
        { y: 1.38, r: 0.22 },
      ];
      for (const rg of rings) {
        root.add(torus(rg.r, 0.048, p.copper, 0, rg.y, 0));
      }
      // Gleaming glowing chrome-blue electrode orb
      const topOrb = sphere(0.22, p.glowBlue, 0, 1.66, 0, 16);
      root.add(topOrb);
      root.add(torus(0.26, 0.035, p.steelLight, 0, 1.54, 0));
      break;
    }

    case 'grand_cannon': {
      // FRENCH GRAND CANNON: monumental fortress turret + massive super-long rifled siege barrel!
      addFoundation(root, w, d, p, 0.18);
      root.add(cyl(0.76, 0.9, 0.42, 12, p.concrete, 0, 0.38, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.72, 0);
      turret.add(box(0.88, 0.48, 1.15, p.factionArmor, 0, 0.05, -0.05));
      turret.add(box(0.66, 0.18, 0.75, p.steelLight, 0, 0.34, -0.15));
      // Giant rifled artillery barrel + hydraulic recoil cylinders + heavy muzzle brake!
      turret.add(cyl(0.11, 0.14, 1.85, 12, p.gunmetal, 0, 0.16, 1.15, Math.PI / 2 - 0.14, 0, 0));
      turret.add(cyl(0.15, 0.15, 0.22, 10, p.steelDark, 0, 0.29, 2.02, Math.PI / 2 - 0.14, 0, 0));
      turret.add(cyl(0.06, 0.06, 0.9, 8, p.brass, -0.14, 0.02, 0.75, Math.PI / 2 - 0.14, 0, 0));
      turret.add(cyl(0.06, 0.06, 0.9, 8, p.brass, 0.14, 0.02, 0.75, Math.PI / 2 - 0.14, 0, 0));
      root.add(turret);
      rig.turret = turret;
      break;
    }

    case 'gap_generator': {
      // Tall dark stealth shroud pylon + spinning radar jamming blades
      root.add(cyl(0.42, 0.5, 0.24, 8, p.steelDark, 0, 0.12, 0));
      root.add(cyl(0.2, 0.32, 1.25, 8, p.factionDark, 0, 0.8, 0));
      const rotor = new THREE.Group();
      rotor.position.set(0, 1.48, 0);
      rotor.add(sphere(0.18, p.glowPurple, 0, 0, 0, 12));
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        rotor.add(box(0.08, 0.22, 0.52, p.steelLight, Math.sin(a) * 0.26, 0, Math.cos(a) * 0.26, 0, a, 0));
      }
      root.add(rotor);
      rig.spinners.push({ obj: rotor, axis: 'y', speed: 2.6 });
      break;
    }

    // ============================================================
    // 29-32. SUPERWEAPONS (SHOWPIECE 3D LANDMARKS!)
    // ============================================================
    case 'nuke_silo': {
      addFoundation(root, w, d, p, 0.2);
      // Heavy sloped concrete missile bunker
      root.add(cyl(1.18, 1.38, 0.42, 12, p.concreteDark, 0, 0.4, 0));
      root.add(torus(0.95, 0.11, p.hazard, 0, 0.62, 0));
      // Open split armored blast doors on left & right!
      root.add(box(0.55, 0.12, 1.25, p.steelDark, -1.02, 0.68, 0, 0, 0, 0.35));
      root.add(box(0.55, 0.12, 1.25, p.steelDark, 1.02, 0.68, 0, 0, 0, -0.35));
      // Deep dark launch pit + towering ICBM Nuclear Missile!!
      root.add(cyl(0.84, 0.84, 0.08, 16, p.gunmetal, 0, 0.6, 0));
      const missile = new THREE.Group();
      missile.position.set(0, 0.62, 0);
      missile.add(cyl(0.32, 0.36, 1.05, 16, p.whitePaint, 0, 0.52, 0));
      missile.add(cyl(0.33, 0.33, 0.18, 16, p.factionArmor, 0, 0.82, 0));
      missile.add(cyl(0.02, 0.32, 0.58, 16, p.redAlert, 0, 1.34, 0));
      missile.add(torus(0.36, 0.05, p.glowGreen, 0, 0.3, 0));
      root.add(missile);
      rig.pulsers.push({ obj: missile, baseY: 0.62, amp: 0.08, speed: 1.5 });
      break;
    }

    case 'weather_device': {
      addFoundation(root, w, d, p, 0.2);
      // Dramatic Allied Weather Control Spire!
      root.add(cyl(1.05, 1.28, 0.45, 10, p.steelMid, 0, 0.42, 0));
      root.add(cyl(0.35, 0.62, 1.15, 10, p.factionArmor, 0, 1.18, 0));
      // Rotating giant electric storm accelerator ring!
      const ringGroup = new THREE.Group();
      ringGroup.position.set(0, 1.72, 0);
      ringGroup.add(torus(0.95, 0.08, p.copper, 0, 0, 0));
      ringGroup.add(torus(0.72, 0.045, p.glowCyan, 0, 0, 0));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ringGroup.add(cyl(0.05, 0.08, 0.68, 8, p.steelLight, Math.cos(a) * 0.95, 0.28, Math.sin(a) * 0.95));
        ringGroup.add(sphere(0.09, p.glowCyan, Math.cos(a) * 0.95, 0.65, Math.sin(a) * 0.95, 8));
      }
      root.add(ringGroup);
      rig.spinners.push({ obj: ringGroup, axis: 'y', speed: 1.3 });
      root.add(sphere(0.34, p.glowCyan, 0, 1.92, 0, 16));
      break;
    }

    case 'iron_curtain': {
      addFoundation(root, w, d, p, 0.18);
      root.add(cyl(0.82, 0.94, 0.36, 6, p.steelDark, 0, 0.36, 0));
      // 3 towering obsidian-crimson containment spires
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        root.add(cyl(0.14, 0.24, 1.38, 6, p.ironCurtain, Math.cos(a) * 0.52, 1.05, Math.sin(a) * 0.52));
      }
      // Pulsing blood-red Iron Curtain magnetic core!
      const core = sphere(0.38, p.glowRed, 0, 1.25, 0, 16);
      root.add(core);
      rig.pulsers.push({ obj: core, baseY: 1.25, amp: 0.1, speed: 2.8 });
      const r1 = torus(0.56, 0.045, p.ironCurtain, 0, 1.25, 0, 0.8);
      root.add(r1);
      rig.spinners.push({ obj: r1, axis: 'y', speed: 2.2 });
      break;
    }

    case 'chronosphere': {
      addFoundation(root, w, d, p, 0.18);
      root.add(box(1.62, 0.38, 1.46, p.steelLight, 0, 0.36, 0));
      // Iconic twin electric-blue chronal crystal domes + interlocking gyroscope rings!
      for (const sx of [-0.42, 0.42]) {
        root.add(cyl(0.38, 0.44, 0.22, 14, p.factionArmor, sx, 0.64, 0));
        root.add(sphere(0.36, p.glassCyan, sx, 1.04, 0, 16));
        root.add(sphere(0.18, p.glowBlue, sx, 1.04, 0, 12));
        const gyro = torus(0.45, 0.035, p.copper, sx, 1.04, 0, 0.6);
        root.add(gyro);
        rig.spinners.push({ obj: gyro, axis: 'y', speed: sx < 0 ? 2.4 : -2.4 });
      }
      // Energy bridge connecting the two spheres
      root.add(cyl(0.06, 0.06, 0.72, 8, p.glowCyan, 0, 1.04, 0, 0, 0, Math.PI / 2));
      break;
    }

    // ============================================================
    // 33-37. NEUTRAL TECH & URBAN STRUCTURES
    // ============================================================
    case 'tech_oil_derrick': {
      addFoundation(root, w, d, p, 0.12);
      // Storage oil tank
      root.add(cyl(0.32, 0.34, 0.56, 12, p.factionArmor, -0.5, 0.42, 0.38));
      // Steel lattice derrick A-frame
      for (const sx of [-0.26, 0.26]) {
        for (const sz of [-0.26, 0.26]) {
          root.add(cyl(0.035, 0.05, 1.48, 6, p.steelDark, sx * 0.7, 0.84, sz * 0.7, sz * 0.25, 0, -sx * 0.25));
        }
      }
      // Animated nodding horsehead pumpjack beam!
      const beam = new THREE.Group();
      beam.position.set(0.1, 1.34, 0);
      beam.add(box(1.18, 0.1, 0.14, p.yellowPaint, 0, 0, 0));
      beam.add(box(0.18, 0.32, 0.2, p.steelDark, 0.56, -0.05, 0));
      beam.add(cyl(0.02, 0.02, 1.15, 5, p.gunmetal, 0.56, -0.62, 0));
      root.add(beam);
      rig.rockers.push({ obj: beam, axis: 'z', amp: 0.28, speed: 2.5 });
      break;
    }

    case 'tech_hospital': {
      addFoundation(root, w, d, p, 0.14);
      root.add(box(1.62, 0.82, 1.38, p.whitePaint, 0, 0.55, 0));
      const crossMat = new THREE.MeshStandardMaterial({ map: textures.hospitalCrossTex, roughness: 0.45 });
      root.add(box(1.1, 0.06, 1.1, crossMat, 0, 0.99, 0));
      root.add(box(0.5, 0.32, 0.35, p.glassCyan, 0, 0.34, 0.72));
      break;
    }

    case 'tech_airport': {
      addFoundation(root, w, d, p, 0.1);
      const padMat = new THREE.MeshStandardMaterial({ map: textures.helipadTex, roughness: 0.8 });
      root.add(box(1.8, 0.08, 1.5, padMat, 0.4, 0.16, 0));
      root.add(box(0.85, 0.65, 1.35, p.steelMid, -0.88, 0.46, 0));
      const radar = new THREE.Group();
      radar.position.set(-0.88, 1.05, 0);
      radar.add(box(0.58, 0.14, 0.08, p.yellowPaint, 0, 0, 0));
      root.add(radar);
      rig.spinners.push({ obj: radar, axis: 'y', speed: 2.1 });
      break;
    }

    case 'civilian_building': {
      addFoundation(root, w, d, p, 0.1);
      // Realistic multi-story urban apartment/office tower with windows & rooftop AC units!
      root.add(box(1.56, 1.52, 1.48, p.urbanFacade, 0, 0.86, 0));
      root.add(box(1.64, 0.1, 1.56, p.concreteDark, 0, 1.65, 0));
      // Rooftop HVAC & stairwell shed
      root.add(box(0.48, 0.3, 0.44, p.concrete, -0.35, 1.84, -0.25));
      root.add(box(0.32, 0.18, 0.32, p.steelMid, 0.38, 1.78, 0.25));
      // Garrison flag poles (shown dynamically when infantry occupy building!)
      const flags = new THREE.Group();
      flags.visible = false;
      for (const sx of [-0.55, 0.55]) {
        flags.add(cyl(0.025, 0.025, 0.65, 6, p.steelLight, sx, 1.98, 0.55));
        flags.add(box(0.34, 0.22, 0.04, p.factionArmor, sx + 0.17, 2.16, 0.55));
      }
      root.add(flags);
      rig.garrisonFlags = flags;
      break;
    }

    case 'ore_drill': {
      // Subterranean glowing gold ore drill rig!
      root.add(cyl(0.45, 0.55, 0.18, 8, p.steelDark, 0, 0.09, 0));
      const auger = cyl(0.24, 0.1, 0.72, 8, p.brass, 0, 0.46, 0);
      root.add(auger);
      rig.spinners.push({ obj: auger, axis: 'y', speed: 2.4 });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        root.add(cyl(0.04, 0.05, 0.88, 6, p.yellowPaint, Math.cos(a) * 0.32, 0.48, Math.sin(a) * 0.32));
      }
      root.add(sphere(0.14, p.glowAmber, 0, 0.94, 0, 10));
      break;
    }

    default: {
      addFoundation(root, w, d, p, 0.16);
      root.add(box(w * 0.75, 0.85, d * 0.75, p.factionArmor, 0, 0.58, 0));
      break;
    }
  }

  return rig;
}
