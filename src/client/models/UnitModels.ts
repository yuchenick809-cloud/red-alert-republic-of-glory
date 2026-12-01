import * as THREE from 'three';
import type { MapDef } from '../../shared/types';
import { createTree3D } from './Terrain3D';
import { type MaterialPalette, textures } from './TextureFactory';

export interface UnitModelRig {
  root: THREE.Group;
  body: THREE.Group;        // Rotates with movement heading
  turret?: THREE.Group;     // Rotates independently with weapon facing
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  deployedExtras?: THREE.Group;  // Sandbag bunker / Desolator rad ring
  disguiseTree?: THREE.Group;    // Mirage tank 3D tree camouflage!
  oreFillMesh?: THREE.Mesh;      // Harvester visual cargo fill!
  spinners: Array<{ obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }>;
  propellers: THREE.Object3D[];
}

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

function sphere(r: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 12): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function torus(r: number, tube: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = Math.PI / 2): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 20), mat);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  return m;
}

// Forward direction in local unit coordinates is +Z!
function addTrackPod(parent: THREE.Group, x: number, y: number, z: number, w: number, h: number, len: number, p: MaterialPalette): void {
  parent.add(box(w, h, len, p.tracks, x, y, z));
  // Armored track mudguard skirt
  parent.add(box(w + 0.03, h * 0.36, len + 0.06, p.steelDark, x, y + h * 0.44, z));
  // Road wheels along inner track
  const wheels = 4;
  for (let i = 0; i < wheels; i++) {
    const wz = z - len * 0.36 + (i / (wheels - 1)) * len * 0.72;
    parent.add(cyl(h * 0.42, h * 0.42, w + 0.02, 8, p.gunmetal, x, y - h * 0.08, wz, 0, 0, Math.PI / 2));
  }
}

function addWheelPair(parent: THREE.Group, halfW: number, y: number, z: number, r: number, p: MaterialPalette): void {
  for (const sx of [-1, 1]) {
    parent.add(cyl(r, r, 0.1, 10, p.tracks, sx * halfW, y, z, 0, 0, Math.PI / 2));
    parent.add(cyl(r * 0.45, r * 0.45, 0.12, 8, p.steelLight, sx * halfW, y, z, 0, 0, Math.PI / 2));
  }
}

function buildHumanoidBase(
  body: THREE.Group,
  p: MaterialPalette,
  opts: {
    torsoMat: THREE.Material;
    legMat: THREE.Material;
    armMat?: THREE.Material;
    headMat?: THREE.Material;
    helmetMat?: THREE.Material;
    helmetStyle?: 'steel' | 'ushanka' | 'hardhat' | 'hood' | 'hazmat' | 'visor' | 'fedora' | 'hair_blonde' | 'bald_crown';
    scale?: number;
    bulky?: boolean;
  }
): { leftLeg: THREE.Group; rightLeg: THREE.Group; weaponMount: THREE.Group } {
  const s = opts.scale ?? 1.0;
  const b = opts.bulky ? 1.32 : 1.0;

  // Articulated legs + boots
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.075 * s * b, 0.22 * s, 0);
  leftLeg.add(box(0.08 * s * b, 0.2 * s, 0.09 * s * b, opts.legMat, 0, -0.09 * s, 0));
  leftLeg.add(box(0.085 * s * b, 0.06 * s, 0.12 * s, p.tracks, 0, -0.19 * s, 0.02 * s));
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.075 * s * b, 0.22 * s, 0);
  rightLeg.add(box(0.08 * s * b, 0.2 * s, 0.09 * s * b, opts.legMat, 0, -0.09 * s, 0));
  rightLeg.add(box(0.085 * s * b, 0.06 * s, 0.12 * s, p.tracks, 0, -0.19 * s, 0.02 * s));
  body.add(rightLeg);

  // Torso + tactical vest + belt
  body.add(box(0.24 * s * b, 0.26 * s, 0.15 * s * b, opts.torsoMat, 0, 0.35 * s, 0));
  body.add(box(0.25 * s * b, 0.05 * s, 0.16 * s * b, p.tracks, 0, 0.24 * s, 0));
  // Shoulder armor pads
  const armMat = opts.armMat ?? opts.torsoMat;
  body.add(box(0.075 * s * b, 0.19 * s, 0.08 * s * b, armMat, -0.15 * s * b, 0.36 * s, 0.04 * s, -0.55, 0, 0));
  body.add(box(0.075 * s * b, 0.19 * s, 0.08 * s * b, armMat, 0.15 * s * b, 0.36 * s, 0.04 * s, -0.55, 0, 0));

  // Head
  body.add(sphere(0.095 * s, opts.headMat ?? p.skin, 0, 0.56 * s, 0, 10));

  // Distinct Headgear
  const hm = opts.helmetMat ?? p.factionArmor;
  if (opts.helmetStyle === 'steel') {
    const h = sphere(0.112 * s, hm, 0, 0.59 * s, -0.005 * s, 10);
    h.scale.set(1.02, 0.8, 1.08);
    body.add(h);
  } else if (opts.helmetStyle === 'ushanka') {
    body.add(box(0.2 * s, 0.13 * s, 0.2 * s, p.coatBrown, 0, 0.62 * s, 0));
    body.add(box(0.06 * s, 0.05 * s, 0.03 * s, p.redAlert, 0, 0.63 * s, 0.1 * s));
  } else if (opts.helmetStyle === 'hardhat') {
    body.add(sphere(0.115 * s, p.yellowPaint, 0, 0.6 * s, 0, 10));
    body.add(cyl(0.135 * s, 0.135 * s, 0.025 * s, 10, p.yellowPaint, 0, 0.57 * s, 0.02 * s));
  } else if (opts.helmetStyle === 'hood') {
    body.add(sphere(0.125 * s, p.olive, 0, 0.58 * s, -0.02 * s, 10));
    body.add(box(0.26 * s, 0.28 * s, 0.07 * s, p.olive, 0, 0.36 * s, -0.1 * s, 0.15, 0, 0));
  } else if (opts.helmetStyle === 'hazmat') {
    body.add(sphere(0.125 * s, p.yellowPaint, 0, 0.58 * s, 0, 12));
    body.add(box(0.14 * s, 0.09 * s, 0.08 * s, p.glassCyan, 0, 0.57 * s, 0.09 * s));
  } else if (opts.helmetStyle === 'visor') {
    body.add(sphere(0.12 * s, hm, 0, 0.58 * s, 0, 10));
    body.add(box(0.16 * s, 0.06 * s, 0.06 * s, p.glowCyan, 0, 0.57 * s, 0.09 * s));
  } else if (opts.helmetStyle === 'fedora') {
    body.add(cyl(0.16 * s, 0.16 * s, 0.02 * s, 12, p.steelDark, 0, 0.62 * s, 0));
    body.add(cyl(0.09 * s, 0.1 * s, 0.1 * s, 10, p.steelDark, 0, 0.67 * s, 0));
  } else if (opts.helmetStyle === 'hair_blonde') {
    body.add(sphere(0.105 * s, p.hairBlonde, 0, 0.59 * s, -0.03 * s, 10));
    body.add(box(0.14 * s, 0.14 * s, 0.08 * s, p.hairBlonde, 0, 0.5 * s, -0.09 * s));
  } else if (opts.helmetStyle === 'bald_crown') {
    body.add(torus(0.1 * s, 0.02 * s, p.steelLight, 0, 0.6 * s, 0));
    body.add(sphere(0.045 * s, p.glowPurple, 0, 0.62 * s, 0.09 * s, 8));
  }

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.08 * s * b, 0.34 * s, 0.12 * s);
  body.add(weaponMount);

  return { leftLeg, rightLeg, weaponMount };
}

function buildSandbagBunker(p: MaterialPalette, includeAtTube: boolean): THREE.Group {
  const g = new THREE.Group();
  // Realistic curved stacked sandbag fortification!
  for (let layer = 0; layer < 2; layer++) {
    for (let i = -2; i <= 2; i++) {
      const ang = i * 0.42;
      const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.14, 4, 8), p.sandbag);
      bag.rotation.z = Math.PI / 2;
      bag.rotation.y = ang;
      bag.position.set(Math.sin(ang) * 0.34, 0.07 + layer * 0.12, Math.cos(ang) * 0.34);
      bag.castShadow = true;
      g.add(bag);
    }
  }
  // Heavy tripod-mounted machine gun!
  g.add(cyl(0.022, 0.025, 0.52, 6, p.gunmetal, 0, 0.3, 0.36, Math.PI / 2, 0, 0));
  g.add(box(0.08, 0.08, 0.22, p.steelDark, 0, 0.3, 0.18));
  g.add(box(0.1, 0.09, 0.08, p.olive, 0.09, 0.28, 0.2));
  if (includeAtTube) {
    // PLA heavy AT/AA rocket tube beside the sandbag bunker!
    g.add(cyl(0.045, 0.045, 0.52, 8, p.olive, -0.14, 0.36, 0.22, Math.PI / 2 - 0.15, 0, 0));
    g.add(cyl(0.055, 0.055, 0.06, 8, p.redAlert, -0.14, 0.4, 0.46, Math.PI / 2 - 0.15, 0, 0));
  }
  return g;
}

export function createUnitModel(defId: string, houseColorHex: string, theme: MapDef['theme']): UnitModelRig {
  const p = textures.getPalette(houseColorHex);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const rig: UnitModelRig = { root, body, spinners: [], propellers: [] };

  switch (defId) {
    // ============================================================
    // 1-18. INFANTRY UNITS (ALL 18 UNIQUELY MODELED!)
    // ============================================================
    case 'pla_soldier': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.olive,
        legMat: p.olive,
        helmetMat: p.olive,
        helmetStyle: 'steel',
        scale: 1.05,
      });
      // Red star on helmet + red tactical collar tabs & chest rig
      body.add(box(0.04, 0.04, 0.03, p.redAlert, 0, 0.65, 0.11));
      body.add(box(0.24, 0.14, 0.06, p.factionCloth, 0, 0.38, 0.08));
      body.add(box(0.18, 0.22, 0.09, p.khaki, 0, 0.37, -0.11));
      // QBZ-95 / AK assault rifle
      h.weaponMount.add(box(0.04, 0.06, 0.42, p.gunmetal, 0, 0, 0.14));
      h.weaponMount.add(cyl(0.014, 0.014, 0.26, 6, p.gunmetal, 0, 0.01, 0.42, Math.PI / 2, 0, 0));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      rig.deployedExtras = buildSandbagBunker(p, true);
      rig.deployedExtras.visible = false;
      body.add(rig.deployedExtras);
      break;
    }

    case 'gi': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.factionCloth,
        legMat: p.khaki,
        helmetMat: p.steelMid,
        helmetStyle: 'steel',
      });
      body.add(box(0.18, 0.2, 0.09, p.khaki, 0, 0.36, -0.1));
      h.weaponMount.add(box(0.04, 0.06, 0.38, p.gunmetal, 0, 0, 0.14));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      rig.deployedExtras = buildSandbagBunker(p, false);
      rig.deployedExtras.visible = false;
      body.add(rig.deployedExtras);
      break;
    }

    case 'conscript': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.coatBrown,
        legMat: p.coatBrown,
        helmetStyle: 'ushanka',
      });
      body.add(box(0.24, 0.1, 0.16, p.factionCloth, 0, 0.41, 0));
      h.weaponMount.add(box(0.035, 0.055, 0.42, p.gunmetal, 0, 0, 0.15));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'dog': {
      // Realistic 4-legged German Shepherd Attack Dog!
      const fur = p.coatBrown;
      body.add(box(0.18, 0.16, 0.44, fur, 0, 0.24, 0));
      body.add(box(0.2, 0.12, 0.14, p.factionCloth, 0, 0.26, 0.06)); // Military harness
      body.add(box(0.14, 0.14, 0.16, fur, 0, 0.34, 0.25)); // Head
      body.add(box(0.08, 0.07, 0.12, p.tracks, 0, 0.31, 0.36)); // Snout
      // Pointed ears + wagging tail
      body.add(box(0.04, 0.08, 0.04, p.tracks, -0.05, 0.43, 0.22));
      body.add(box(0.04, 0.08, 0.04, p.tracks, 0.05, 0.43, 0.22));
      body.add(cyl(0.025, 0.03, 0.2, 6, fur, 0, 0.28, -0.26, -0.7, 0, 0));
      const fl = new THREE.Group();
      fl.position.set(0, 0.18, 0.15);
      fl.add(box(0.05, 0.18, 0.05, fur, -0.07, -0.09, 0));
      fl.add(box(0.05, 0.18, 0.05, fur, 0.07, -0.09, -0.3));
      const fr = new THREE.Group();
      fr.position.set(0, 0.18, 0.15);
      fr.add(box(0.05, 0.18, 0.05, fur, 0.07, -0.09, 0));
      fr.add(box(0.05, 0.18, 0.05, fur, -0.07, -0.09, -0.3));
      body.add(fl, fr);
      rig.leftLeg = fl;
      rig.rightLeg = fr;
      break;
    }

    case 'engineer':
    case 'china_engineer': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: defId === 'china_engineer' ? p.factionCloth : p.khaki,
        legMat: p.steelDark,
        helmetStyle: 'hardhat',
      });
      // Tool backpack & oversized steel pipe wrench!
      body.add(box(0.2, 0.24, 0.12, p.yellowPaint, 0, 0.38, -0.12));
      h.weaponMount.add(box(0.04, 0.04, 0.38, p.steelLight, 0, 0.02, 0.14));
      h.weaponMount.add(box(0.11, 0.08, 0.08, p.steelLight, 0, 0.02, 0.34));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'rocketeer': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.factionArmor,
        legMat: p.steelMid,
        helmetMat: p.whitePaint,
        helmetStyle: 'visor',
        scale: 1.06,
      });
      // Twin jetpack turbine thruster cylinders + glowing exhaust plumes!
      for (const sx of [-0.09, 0.09]) {
        body.add(cyl(0.06, 0.07, 0.32, 8, p.steelLight, sx, 0.38, -0.14));
        body.add(cyl(0.02, 0.055, 0.24, 8, p.glowAmber, sx, 0.12, -0.14));
      }
      // Small stability wing fins
      body.add(box(0.62, 0.03, 0.18, p.factionArmor, 0, 0.44, -0.16));
      h.weaponMount.add(box(0.06, 0.08, 0.42, p.gunmetal, 0, 0, 0.16));
      break;
    }

    case 'flak_trooper': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.steelDark,
        legMat: p.steelDark,
        helmetMat: p.factionArmor,
        helmetStyle: 'visor',
        bulky: true,
      });
      // Shoulder-mounted Flak rotary launcher + ammo drum!
      h.weaponMount.add(cyl(0.055, 0.065, 0.56, 8, p.gunmetal, 0.04, 0.12, 0.18, Math.PI / 2 - 0.18, 0, 0));
      h.weaponMount.add(cyl(0.08, 0.08, 0.08, 10, p.factionArmor, 0.1, 0.04, 0.1, 0, 0, Math.PI / 2));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'tesla_trooper': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.steelMid,
        legMat: p.steelDark,
        helmetMat: p.steelLight,
        helmetStyle: 'visor',
        scale: 1.15,
        bulky: true,
      });
      // Twin copper capacitor coils on back + high-voltage electric arc cannon!
      for (const sx of [-0.11, 0.11]) {
        body.add(cyl(0.06, 0.06, 0.34, 8, p.copper, sx, 0.46, -0.16));
        body.add(sphere(0.05, p.glowBlue, sx, 0.65, -0.16, 8));
      }
      h.weaponMount.add(cyl(0.045, 0.055, 0.48, 8, p.copper, 0, 0, 0.2, Math.PI / 2, 0, 0));
      h.weaponMount.add(sphere(0.065, p.glowCyan, 0, 0, 0.46, 8));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'sniper': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.olive,
        legMat: p.olive,
        helmetStyle: 'hood',
      });
      // Extra-long suppressed sniper rifle with optical scope!
      h.weaponMount.add(cyl(0.016, 0.02, 0.78, 6, p.gunmetal, 0, 0.02, 0.3, Math.PI / 2, 0, 0));
      h.weaponMount.add(cyl(0.022, 0.022, 0.22, 6, p.steelDark, 0, 0.065, 0.15, Math.PI / 2, 0, 0));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'desolator': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.yellowPaint,
        legMat: p.olive,
        helmetStyle: 'hazmat',
        scale: 1.12,
        bulky: true,
      });
      // Back-mounted glowing green radioactive tank & rad sprayer!
      body.add(cyl(0.11, 0.11, 0.34, 10, p.glowGreen, 0, 0.42, -0.17));
      h.weaponMount.add(cyl(0.045, 0.055, 0.56, 8, p.steelDark, 0, 0, 0.22, Math.PI / 2, 0, 0));
      h.weaponMount.add(sphere(0.07, p.glowGreen, 0, 0, 0.52, 8));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      const radRing = new THREE.Group();
      radRing.add(torus(0.45, 0.04, p.glowGreen, 0, 0.06, 0));
      radRing.visible = false;
      rig.deployedExtras = radRing;
      body.add(radRing);
      break;
    }

    case 'terrorist': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.khaki,
        legMat: p.coatBrown,
        helmetMat: p.redAlert,
        helmetStyle: 'steel',
      });
      // Visible red dynamite bundles strapped to chest & back!
      for (const bx of [-0.07, 0, 0.07]) {
        body.add(cyl(0.028, 0.028, 0.22, 6, p.redAlert, bx, 0.36, 0.1));
        body.add(cyl(0.028, 0.028, 0.22, 6, p.redAlert, bx, 0.36, -0.1));
      }
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'spy': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.steelDark,
        legMat: p.gunmetal,
        helmetStyle: 'fedora',
      });
      h.weaponMount.add(box(0.03, 0.05, 0.26, p.gunmetal, 0, 0, 0.12));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'chrono_legionnaire': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.whitePaint,
        legMat: p.factionArmor,
        helmetMat: p.whitePaint,
        helmetStyle: 'visor',
        scale: 1.08,
        bulky: true,
      });
      body.add(cyl(0.075, 0.075, 0.34, 10, p.glowCyan, -0.07, 0.42, -0.15));
      body.add(cyl(0.075, 0.075, 0.34, 10, p.glowCyan, 0.07, 0.42, -0.15));
      h.weaponMount.add(cyl(0.04, 0.05, 0.54, 8, p.glowBlue, 0, 0, 0.22, Math.PI / 2, 0, 0));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'tanya': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.factionCloth,
        legMat: p.steelDark,
        armMat: p.skin,
        helmetStyle: 'hair_blonde',
        scale: 1.08,
      });
      // Dual silver pistols + C4 pack on hip!
      body.add(box(0.04, 0.06, 0.24, p.steelLight, -0.16, 0.36, 0.22));
      body.add(box(0.04, 0.06, 0.24, p.steelLight, 0.16, 0.36, 0.22));
      body.add(box(0.14, 0.14, 0.08, p.redAlert, 0, 0.32, -0.11));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'china_seal': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.gunmetal,
        legMat: p.steelDark,
        helmetMat: p.gunmetal,
        helmetStyle: 'visor',
        scale: 1.08,
      });
      // Night vision glowing green + silenced MP5 + C4 pack!
      body.add(box(0.14, 0.045, 0.06, p.glowGreen, 0, 0.62, 0.11));
      body.add(box(0.18, 0.2, 0.1, p.redAlert, 0, 0.38, -0.12));
      h.weaponMount.add(box(0.045, 0.065, 0.44, p.gunmetal, 0, 0, 0.18));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'crazy_ivan': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.steelMid,
        legMat: p.coatBrown,
        helmetMat: p.steelDark,
        helmetStyle: 'visor',
        bulky: true,
      });
      body.add(box(0.24, 0.22, 0.12, p.glowAmber, 0, 0.38, -0.14));
      h.weaponMount.add(sphere(0.08, p.glowRed, 0, 0, 0.16, 8));
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    case 'yuri': {
      const h = buildHumanoidBase(body, p, {
        torsoMat: p.glowPurple,
        legMat: p.steelDark,
        helmetStyle: 'bald_crown',
        scale: 1.1,
      });
      // Flowing purple psionic cape + levitating psychic ring
      body.add(box(0.32, 0.42, 0.06, p.factionDark, 0, 0.3, -0.12, 0.14, 0, 0));
      const halo = torus(0.2, 0.02, p.glowPurple, 0, 0.72, 0);
      body.add(halo);
      rig.spinners.push({ obj: halo, axis: 'y', speed: 3.0 });
      rig.leftLeg = h.leftLeg;
      rig.rightLeg = h.rightLeg;
      break;
    }

    // ============================================================
    // 19-37. GROUND & AMPHIBIOUS VEHICLES (ALL 19 DETAILED!)
    // ============================================================
    case 'mcv_china':
    case 'mcv_allied':
    case 'mcv_soviet': {
      // Colossal 8-wheeled Mobile Construction Vehicle!
      body.add(box(0.95, 0.32, 1.56, p.steelDark, 0, 0.3, 0));
      for (const wz of [-0.56, -0.18, 0.2, 0.56]) {
        addWheelPair(body, 0.5, 0.18, wz, 0.18, p);
      }
      // Armored forward command cab + wide tinted windshield
      body.add(box(0.84, 0.38, 0.44, p.factionArmor, 0, 0.62, 0.52));
      body.add(box(0.76, 0.18, 0.12, p.glassCyan, 0, 0.68, 0.72));
      // Folded construction deck + yellow gantry boom & hazard bumpers
      body.add(box(0.9, 0.48, 0.96, p.steelLight, 0, 0.68, -0.22));
      body.add(box(0.82, 0.14, 0.88, p.factionArmor, 0, 0.96, -0.22));
      body.add(box(0.24, 0.18, 1.1, p.yellowPaint, 0.26, 1.02, -0.12));
      body.add(box(0.98, 0.12, 0.12, p.hazard, 0, 0.26, 0.8));
      break;
    }

    case 'miner_china':
    case 'miner_chrono':
    case 'miner_war': {
      const isChina = defId === 'miner_china';
      const isChrono = defId === 'miner_chrono';
      // Wide heavy armored chassis + tracks (or amphibious pontoons for China!)
      addTrackPod(body, -0.44, 0.18, 0, 0.22, 0.28, 1.25, p);
      addTrackPod(body, 0.44, 0.18, 0, 0.22, 0.28, 1.25, p);
      body.add(box(0.74, 0.3, 1.28, p.steelMid, 0, 0.32, 0));
      // Cab
      body.add(box(0.68, 0.3, 0.42, p.factionArmor, 0, 0.6, 0.38));
      body.add(box(0.58, 0.14, 0.08, p.glassCyan, 0, 0.64, 0.58));
      // Front rotating golden ore-crusher scoop roller!
      const roller = cyl(0.16, 0.16, 0.88, 10, p.yellowPaint, 0, 0.18, 0.76, 0, 0, Math.PI / 2);
      body.add(roller);
      rig.spinners.push({ obj: roller, axis: 'x', speed: 4.0 });
      // Open rear ore dump hopper with dynamic gold/gem cargo mesh!
      body.add(box(0.76, 0.34, 0.72, p.steelDark, 0, 0.58, -0.24));
      const cargo = box(0.64, 0.24, 0.6, p.brass, 0, 0.74, -0.24);
      cargo.scale.y = 0.1;
      body.add(cargo);
      rig.oreFillMesh = cargo;

      if (isChrono) {
        // Twin glowing blue Chronosphere warp capacitor rings on rear!
        body.add(torus(0.24, 0.04, p.glowBlue, -0.24, 0.72, -0.64, 0));
        body.add(torus(0.24, 0.04, p.glowBlue, 0.24, 0.72, -0.64, 0));
      } else {
        // Armed self-defense MG/autocannon turret (China & War Miner!)
        const turret = new THREE.Group();
        turret.position.set(0, 0.78, 0.36);
        turret.add(box(0.26, 0.18, 0.28, isChina ? p.factionArmor : p.steelDark, 0, 0, 0));
        turret.add(cyl(0.028, 0.032, 0.46, 6, p.gunmetal, 0, 0.02, 0.28, Math.PI / 2, 0, 0));
        body.add(turret);
        rig.turret = turret;
      }
      break;
    }

    case 'type99': {
      // CHINA TYPE-99 MAIN BATTLE TANK: sloped ERA hull + iconic wedge-shaped composite turret + 125mm smoothbore!
      addTrackPod(body, -0.4, 0.16, 0, 0.2, 0.26, 1.18, p);
      addTrackPod(body, 0.4, 0.16, 0, 0.2, 0.26, 1.18, p);
      body.add(box(0.68, 0.24, 1.12, p.factionArmor, 0, 0.28, 0));
      // Sloped front glacis ERA bricks
      body.add(box(0.64, 0.12, 0.32, p.olive, 0, 0.32, 0.56, 0.38, 0, 0));
      // Rear engine exhaust grille
      body.add(box(0.56, 0.08, 0.26, p.steelDark, 0, 0.42, -0.4));

      const turret = new THREE.Group();
      turret.position.set(0, 0.46, 0.04);
      // Wedge-shaped Type-99 turret front cheeks!
      turret.add(box(0.56, 0.22, 0.56, p.factionArmor, 0, 0.08, -0.04));
      turret.add(box(0.32, 0.2, 0.28, p.factionArmor, -0.15, 0.08, 0.26, 0, 0.42, 0));
      turret.add(box(0.32, 0.2, 0.28, p.factionArmor, 0.15, 0.08, 0.26, 0, -0.42, 0));
      // Thermal laser dazzler sight + commander cupola + whip antenna
      turret.add(box(0.14, 0.12, 0.14, p.steelDark, -0.16, 0.24, -0.08));
      turret.add(cyl(0.01, 0.012, 0.55, 4, p.steelLight, -0.22, 0.42, -0.24));
      // Long 125mm smoothbore barrel + bore evacuator
      turret.add(cyl(0.036, 0.044, 0.96, 8, p.gunmetal, 0, 0.1, 0.68, Math.PI / 2, 0, 0));
      turret.add(cyl(0.056, 0.056, 0.18, 8, p.steelMid, 0, 0.1, 0.72, Math.PI / 2, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'grizzly': {
      // ALLIED GRIZZLY TANK (Abrams-style sleek angular armor)
      addTrackPod(body, -0.37, 0.15, 0, 0.18, 0.24, 1.08, p);
      addTrackPod(body, 0.37, 0.15, 0, 0.18, 0.24, 1.08, p);
      body.add(box(0.62, 0.22, 1.04, p.factionArmor, 0, 0.26, 0));
      body.add(box(0.58, 0.12, 0.28, p.steelLight, 0, 0.3, 0.5, 0.4, 0, 0));

      const turret = new THREE.Group();
      turret.position.set(0, 0.42, 0.02);
      turret.add(box(0.52, 0.22, 0.64, p.factionArmor, 0, 0.08, -0.04));
      turret.add(box(0.46, 0.14, 0.18, p.steelDark, 0, 0.1, -0.4)); // Rear bustle rack
      turret.add(cyl(0.034, 0.042, 0.85, 8, p.gunmetal, 0, 0.09, 0.58, Math.PI / 2, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'rhino': {
      // SOVIET RHINO HEAVY TANK: thick riveted hull + wide boxy heavy turret + rear fuel drums!
      addTrackPod(body, -0.44, 0.17, 0, 0.22, 0.28, 1.22, p);
      addTrackPod(body, 0.44, 0.17, 0, 0.22, 0.28, 1.22, p);
      body.add(box(0.72, 0.28, 1.16, p.factionArmor, 0, 0.3, 0));
      // Twin Soviet external rear fuel drums
      body.add(cyl(0.09, 0.09, 0.32, 10, p.steelDark, -0.2, 0.36, -0.62, 0, 0, Math.PI / 2));
      body.add(cyl(0.09, 0.09, 0.32, 10, p.steelDark, 0.2, 0.36, -0.62, 0, 0, Math.PI / 2));

      const turret = new THREE.Group();
      turret.position.set(0, 0.48, 0.02);
      turret.add(box(0.64, 0.28, 0.68, p.factionArmor, 0, 0.1, -0.02));
      turret.add(cyl(0.12, 0.14, 0.08, 10, p.steelDark, -0.14, 0.26, -0.12));
      // Heavy 120mm gun + muzzle brake
      turret.add(cyl(0.044, 0.054, 0.94, 8, p.gunmetal, 0, 0.11, 0.68, Math.PI / 2, 0, 0));
      turret.add(box(0.11, 0.09, 0.14, p.steelDark, 0, 0.11, 1.14));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'apocalypse': {
      // APOCALYPSE TANK: COLOSSAL QUAD-TRACK MAMMOTH + TWIN 120MM CANNONS + REAR AA MISSILE PODS!!
      // 4 independent massive armored track pods!
      addTrackPod(body, -0.56, 0.2, 0.42, 0.28, 0.34, 0.72, p);
      addTrackPod(body, 0.56, 0.2, 0.42, 0.28, 0.34, 0.72, p);
      addTrackPod(body, -0.56, 0.2, -0.44, 0.28, 0.34, 0.72, p);
      addTrackPod(body, 0.56, 0.2, -0.44, 0.28, 0.34, 0.72, p);
      // Heavy wide main hull
      body.add(box(0.92, 0.36, 1.48, p.factionArmor, 0, 0.36, 0));
      body.add(box(0.86, 0.16, 0.4, p.steelDark, 0, 0.4, 0.76, 0.42, 0, 0));
      // Heavy rear exhaust stacks
      body.add(cyl(0.08, 0.09, 0.42, 8, p.gunmetal, -0.34, 0.58, -0.64));
      body.add(cyl(0.08, 0.09, 0.42, 8, p.gunmetal, 0.34, 0.58, -0.64));

      const turret = new THREE.Group();
      turret.position.set(0, 0.62, -0.02);
      turret.add(box(0.84, 0.34, 0.92, p.factionArmor, 0, 0.12, -0.04));
      turret.add(box(0.68, 0.12, 0.65, p.factionDark, 0, 0.32, -0.06));
      // Twin parallel massive 120mm cannons with muzzle brakes!!
      for (const bx of [-0.17, 0.17]) {
        turret.add(cyl(0.052, 0.062, 1.15, 10, p.gunmetal, bx, 0.12, 0.85, Math.PI / 2, 0, 0));
        turret.add(box(0.12, 0.11, 0.16, p.steelMid, bx, 0.12, 1.42));
      }
      // Twin rear Mammoth Tusk Anti-Air SAM Missile Pods!!
      for (const mx of [-0.46, 0.46]) {
        const pod = box(0.22, 0.24, 0.36, p.steelMid, mx, 0.28, -0.26, -0.38, 0, 0);
        turret.add(pod);
        turret.add(sphere(0.045, p.redAlert, mx - 0.04, 0.35, -0.1, 6));
        turret.add(sphere(0.045, p.redAlert, mx + 0.04, 0.35, -0.1, 6));
      }
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'ifv': {
      // Fast 6-wheeled Allied/China Multipurpose IFV!
      body.add(box(0.66, 0.28, 1.05, p.factionArmor, 0, 0.32, 0));
      body.add(box(0.62, 0.16, 0.3, p.glassCyan, 0, 0.38, 0.48, 0.45, 0, 0));
      for (const wz of [-0.36, 0, 0.36]) addWheelPair(body, 0.36, 0.15, wz, 0.15, p);

      const turret = new THREE.Group();
      turret.position.set(0, 0.52, -0.08);
      turret.add(box(0.38, 0.26, 0.44, p.steelMid, 0, 0.08, 0, -0.25, 0, 0));
      for (const rx of [-0.1, 0.1]) {
        turret.add(cyl(0.045, 0.045, 0.48, 8, p.redAlert, rx, 0.12, 0.08, Math.PI / 2 - 0.25, 0, 0));
      }
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'flak_track': {
      // Soviet Half-Track APC + Open-top Rotary Flak Turret!
      addTrackPod(body, -0.36, 0.15, -0.2, 0.16, 0.24, 0.72, p);
      addTrackPod(body, 0.36, 0.15, -0.2, 0.16, 0.24, 0.72, p);
      addWheelPair(body, 0.36, 0.15, 0.42, 0.15, p);
      body.add(box(0.68, 0.3, 1.15, p.factionArmor, 0, 0.34, 0));
      body.add(box(0.6, 0.16, 0.26, p.glass, 0, 0.48, 0.35));

      const turret = new THREE.Group();
      turret.position.set(0, 0.56, -0.22);
      turret.add(cyl(0.22, 0.26, 0.18, 10, p.steelDark, 0, 0, 0));
      turret.add(cyl(0.032, 0.04, 0.62, 8, p.gunmetal, -0.07, 0.1, 0.22, Math.PI / 2 - 0.45, 0, 0));
      turret.add(cyl(0.032, 0.04, 0.62, 8, p.gunmetal, 0.07, 0.1, 0.22, Math.PI / 2 - 0.45, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'terror_drone': {
      // 4-legged Articulated Spider Robot!
      body.add(sphere(0.22, p.gunmetal, 0, 0.26, 0, 12));
      body.add(box(0.24, 0.1, 0.28, p.factionArmor, 0, 0.36, -0.02));
      body.add(sphere(0.075, p.glowRed, 0, 0.28, 0.2, 8)); // Glowing optical red eye!
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Group();
          leg.position.set(sx * 0.16, 0.24, sz * 0.14);
          leg.add(box(0.32, 0.045, 0.045, p.steelLight, sx * 0.14, 0.06, sz * 0.06, 0, 0, sx * 0.45));
          leg.add(box(0.045, 0.3, 0.045, p.steelDark, sx * 0.3, -0.08, sz * 0.12, 0, 0, -sx * 0.25));
          body.add(leg);
        }
      }
      break;
    }

    case 'tank_destroyer': {
      // GERMAN TANK DESTROYER: Heavy sloped casemate + massive fixed anti-tank cannon!
      addTrackPod(body, -0.44, 0.17, 0, 0.22, 0.28, 1.28, p);
      addTrackPod(body, 0.44, 0.17, 0, 0.22, 0.28, 1.28, p);
      body.add(box(0.76, 0.34, 1.22, p.factionArmor, 0, 0.36, 0));
      body.add(box(0.72, 0.28, 0.62, p.steelMid, 0, 0.56, 0.1, 0.42, 0, 0));
      // Massive high-velocity long barrel
      body.add(cyl(0.048, 0.062, 1.38, 10, p.gunmetal, 0, 0.52, 0.96, Math.PI / 2, 0, 0));
      body.add(box(0.14, 0.11, 0.16, p.steelDark, 0, 0.52, 1.65));
      break;
    }

    case 'tesla_tank': {
      // RUSSIAN TESLA TANK: Armored hull + twin angled copper Tesla coils!
      addTrackPod(body, -0.4, 0.16, 0, 0.2, 0.26, 1.15, p);
      addTrackPod(body, 0.4, 0.16, 0, 0.2, 0.26, 1.15, p);
      body.add(box(0.68, 0.28, 1.12, p.factionArmor, 0, 0.32, 0));

      const turret = new THREE.Group();
      turret.position.set(0, 0.48, 0);
      turret.add(cyl(0.32, 0.36, 0.2, 10, p.steelDark, 0, 0.06, 0));
      for (const sx of [-0.15, 0.15]) {
        const coil = new THREE.Group();
        coil.position.set(sx, 0.16, 0.05);
        coil.rotation.x = 0.28;
        coil.add(cyl(0.05, 0.07, 0.52, 8, p.steelLight, 0, 0.25, 0));
        coil.add(torus(0.11, 0.025, p.copper, 0, 0.2, 0));
        coil.add(torus(0.09, 0.025, p.copper, 0, 0.36, 0));
        coil.add(sphere(0.08, p.glowBlue, 0, 0.54, 0, 10));
        turret.add(coil);
      }
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'demo_truck': {
      // LIBYAN DEMOLITION TRUCK: 6x6 military cargo truck carrying a huge glowing Nuclear Warhead!
      for (const wz of [-0.42, -0.05, 0.42]) addWheelPair(body, 0.38, 0.16, wz, 0.16, p);
      body.add(box(0.7, 0.2, 1.24, p.steelDark, 0, 0.26, 0));
      body.add(box(0.66, 0.36, 0.38, p.factionArmor, 0, 0.5, 0.4));
      body.add(box(0.58, 0.16, 0.08, p.glass, 0, 0.56, 0.58));
      // Huge strapped tactical nuclear bomb in flatbed!
      body.add(cyl(0.24, 0.24, 0.78, 14, p.olive, 0, 0.58, -0.22, Math.PI / 2, 0, 0));
      body.add(sphere(0.24, p.yellowPaint, 0, 0.58, 0.16, 12));
      body.add(torus(0.25, 0.035, p.glowGreen, 0, 0.58, -0.15, 0));
      body.add(box(0.52, 0.04, 0.2, p.redAlert, 0, 0.58, -0.56));
      body.add(box(0.04, 0.52, 0.2, p.redAlert, 0, 0.58, -0.56));
      break;
    }

    case 'mirage_tank': {
      // ALLIED/CHINA MIRAGE TANK + Full 3D Tree Camouflage Mesh!
      addTrackPod(body, -0.36, 0.14, 0, 0.16, 0.22, 1.05, p);
      addTrackPod(body, 0.36, 0.14, 0, 0.16, 0.22, 1.05, p);
      body.add(box(0.6, 0.22, 1.02, p.factionArmor, 0, 0.26, 0));
      const turret = new THREE.Group();
      turret.position.set(0, 0.42, 0);
      turret.add(box(0.46, 0.18, 0.52, p.olive, 0, 0.06, 0));
      turret.add(cyl(0.045, 0.06, 0.58, 8, p.steelLight, 0, 0.08, 0.42, Math.PI / 2, 0, 0));
      turret.add(sphere(0.065, p.glowAmber, 0, 0.08, 0.72, 8));
      body.add(turret);
      rig.turret = turret;

      // Exact matching 3D tree disguise mesh!
      const tree = createTree3D(theme, 1.0);
      tree.visible = false;
      root.add(tree);
      rig.disguiseTree = tree;
      break;
    }

    case 'prism_tank': {
      // PRISM TANK: Futuristic tracked chassis + elevating parabolic mirror dish & glowing prism crystal!
      addTrackPod(body, -0.38, 0.15, 0, 0.18, 0.24, 1.12, p);
      addTrackPod(body, 0.38, 0.15, 0, 0.18, 0.24, 1.12, p);
      body.add(box(0.64, 0.24, 1.08, p.whitePaint, 0, 0.28, 0));
      body.add(box(0.66, 0.09, 0.92, p.factionArmor, 0, 0.42, 0));

      const turret = new THREE.Group();
      turret.position.set(0, 0.52, -0.05);
      turret.add(cyl(0.24, 0.28, 0.18, 10, p.steelMid, 0, 0.06, 0));
      // Parabolic focusing mirror dish
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45),
        p.steelLight
      );
      dish.position.set(0, 0.32, 0.08);
      dish.rotation.x = Math.PI * 0.58;
      turret.add(dish);
      // Glowing cyan prism emitter crystal!
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), p.glowCyan);
      crystal.position.set(0, 0.34, 0.34);
      turret.add(crystal);
      rig.spinners.push({ obj: crystal, axis: 'z', speed: 3.2 });
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'v3_launcher': {
      // SOVIET/CHINA V3 ROCKET LAUNCHER: Heavy 8x8 TEL truck carrying huge white-and-red ballistic V3 rocket!
      for (const wz of [-0.56, -0.18, 0.2, 0.56]) addWheelPair(body, 0.44, 0.18, wz, 0.18, p);
      body.add(box(0.82, 0.24, 1.48, p.steelDark, 0, 0.3, 0));
      body.add(box(0.76, 0.36, 0.42, p.factionArmor, 0, 0.54, 0.52));
      body.add(box(0.68, 0.16, 0.08, p.glass, 0, 0.6, 0.72));
      // Hydraulic steel launch rail + GIANT angled V3 ballistic missile!
      const gantry = new THREE.Group();
      gantry.position.set(0, 0.56, -0.18);
      gantry.rotation.x = -0.34;
      gantry.add(box(0.42, 0.1, 1.25, p.steelMid, 0, 0, 0));
      gantry.add(cyl(0.18, 0.2, 1.28, 14, p.whitePaint, 0, 0.22, 0.08, Math.PI / 2, 0, 0));
      gantry.add(cyl(0.02, 0.18, 0.42, 14, p.redAlert, 0, 0.22, 0.92, Math.PI / 2, 0, 0));
      gantry.add(box(0.54, 0.04, 0.22, p.factionArmor, 0, 0.22, -0.46));
      gantry.add(box(0.04, 0.54, 0.22, p.factionArmor, 0, 0.22, -0.46));
      body.add(gantry);
      break;
    }

    // ============================================================
    // 38-40. AIRCRAFT (HARRIER / BLACK EAGLE / KIROV AIRSHIP!)
    // ============================================================
    case 'harrier': {
      // Allied VTOL Swept-Wing Jet Fighter
      body.add(cyl(0.08, 0.14, 1.25, 10, p.steelLight, 0, 0, 0, Math.PI / 2, 0, 0));
      body.add(cyl(0.01, 0.08, 0.34, 10, p.factionArmor, 0, 0, 0.78, Math.PI / 2, 0, 0));
      // Swept main wings + tailplane
      body.add(box(1.45, 0.045, 0.38, p.steelLight, 0, -0.02, -0.05));
      body.add(box(0.58, 0.04, 0.2, p.factionArmor, 0, 0.02, -0.54));
      body.add(box(0.04, 0.32, 0.26, p.factionArmor, 0, 0.16, -0.52));
      // Clear blue canopy + underwing missiles + afterburner glow
      body.add(sphere(0.11, p.glassCyan, 0, 0.1, 0.28, 10));
      body.add(cyl(0.025, 0.025, 0.36, 6, p.whitePaint, -0.42, -0.08, 0.02, Math.PI / 2, 0, 0));
      body.add(cyl(0.025, 0.025, 0.36, 6, p.whitePaint, 0.42, -0.08, 0.02, Math.PI / 2, 0, 0));
      body.add(sphere(0.09, p.glowAmber, 0, 0, -0.68, 8));
      break;
    }

    case 'black_eagle': {
      // ICONIC FORWARD-SWEPT WING BLACK EAGLE STEALTH JET!
      body.add(cyl(0.08, 0.15, 1.38, 10, p.gunmetal, 0, 0, 0, Math.PI / 2, 0, 0));
      body.add(cyl(0.01, 0.08, 0.4, 10, p.factionArmor, 0, 0, 0.88, Math.PI / 2, 0, 0));
      // Distinctive FORWARD-SWEPT wings!
      body.add(box(0.85, 0.045, 0.28, p.gunmetal, -0.44, 0, 0.1, 0, -0.45, 0));
      body.add(box(0.85, 0.045, 0.28, p.gunmetal, 0.44, 0, 0.1, 0, 0.45, 0));
      // Crimson edge accents & twin canted stealth tail fins
      body.add(box(0.52, 0.04, 0.14, p.factionArmor, 0, 0, 0.48));
      body.add(box(0.04, 0.32, 0.28, p.factionArmor, -0.18, 0.16, -0.54, 0, 0, 0.3));
      body.add(box(0.04, 0.32, 0.28, p.factionArmor, 0.18, 0.16, -0.54, 0, 0, -0.3));
      body.add(sphere(0.11, p.glowCyan, 0, 0.11, 0.32, 10));
      body.add(sphere(0.1, p.glowAmber, 0, 0, -0.74, 8));
      break;
    }

    case 'kirov': {
      // MONUMENTAL 3D KIROV AIRSHIP WITH SHARK-TOOTH NOSE ART & SPINNING PROPELLERS!!
      const kirovMat = new THREE.MeshStandardMaterial({
        map: textures.kirovDecalTex,
        metalness: 0.22,
        roughness: 0.52,
      });
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.68, 22, 16), kirovMat);
      balloon.scale.set(0.82, 0.78, 1.85);
      balloon.rotation.y = -Math.PI / 2;
      balloon.castShadow = true;
      body.add(balloon);
      // Golden nose cap & cruciform tail stabilizers!
      body.add(sphere(0.24, p.brass, 0, 0, 1.18, 12));
      body.add(box(1.15, 0.06, 0.48, p.yellowPaint, 0, 0, -1.04));
      body.add(box(0.06, 1.05, 0.48, p.yellowPaint, 0, 0, -1.04));
      // Underslung armored bomb-bay gondola
      body.add(box(0.32, 0.28, 0.96, p.steelDark, 0, -0.62, 0.08));
      body.add(box(0.28, 0.12, 0.22, p.glowAmber, 0, -0.58, 0.52));
      // Twin side propeller engine nacelles with spinning blades!
      for (const sx of [-0.55, 0.55]) {
        body.add(cyl(0.09, 0.11, 0.36, 8, p.steelMid, sx, -0.36, -0.25, Math.PI / 2, 0, 0));
        const prop = new THREE.Group();
        prop.position.set(sx, -0.36, -0.46);
        prop.add(box(0.38, 0.05, 0.02, p.yellowPaint, 0, 0, 0));
        prop.add(box(0.05, 0.38, 0.02, p.yellowPaint, 0, 0, 0));
        body.add(prop);
        rig.propellers.push(prop);
      }
      break;
    }

    // ============================================================
    // 41-49. NAVAL WARSHIPS (ALL 9 DETAILED 3D VESSELS!)
    // ============================================================
    case 'amphibious_transport': {
      // Realistic LCAC Hovercraft Landing Craft!
      body.add(box(1.06, 0.2, 1.48, p.tracks, 0, 0.1, 0)); // Inflated rubber air cushion skirt
      body.add(box(0.92, 0.16, 1.32, p.steelMid, 0, 0.28, 0));
      body.add(box(0.84, 0.1, 0.36, p.hazard, 0, 0.22, 0.72, 0.35, 0, 0)); // Front drop ramp
      body.add(box(0.28, 0.34, 0.55, p.factionArmor, 0.32, 0.5, 0.1));
      // Twin huge rear ducted propeller fans!
      for (const sx of [-0.28, 0.28]) {
        body.add(torus(0.22, 0.045, p.steelLight, sx, 0.54, -0.52, 0));
        const fan = new THREE.Group();
        fan.position.set(sx, 0.54, -0.52);
        fan.add(box(0.36, 0.05, 0.02, p.yellowPaint, 0, 0, 0));
        fan.add(box(0.05, 0.36, 0.02, p.yellowPaint, 0, 0, 0));
        body.add(fan);
        rig.propellers.push(fan);
      }
      break;
    }

    case 'destroyer': {
      // Stealth-angled steel warship hull + bridge + spinning radar + main deck cannon!
      body.add(box(0.68, 0.34, 1.75, p.steelMid, 0, 0.14, 0));
      body.add(cyl(0.04, 0.34, 0.55, 4, p.steelMid, 0, 0.14, 1.12, Math.PI / 2, Math.PI / 4, 0));
      // Superstructure bridge + spinning naval radar
      body.add(box(0.5, 0.44, 0.65, p.factionArmor, 0, 0.5, -0.05));
      body.add(box(0.46, 0.14, 0.16, p.glassCyan, 0, 0.6, 0.26));
      const radar = box(0.38, 0.08, 0.05, p.whitePaint, 0, 0.88, -0.05);
      body.add(radar);
      rig.spinners.push({ obj: radar, axis: 'y', speed: 2.5 });
      // Forward deck turret
      const turret = new THREE.Group();
      turret.position.set(0, 0.38, 0.58);
      turret.add(box(0.28, 0.18, 0.32, p.steelLight, 0, 0, 0));
      turret.add(cyl(0.03, 0.036, 0.55, 8, p.gunmetal, 0, 0.02, 0.34, Math.PI / 2, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'aegis': {
      // Aegis Cruiser: distinctive octagonal SPY-1 phased-array superstructure + twin SAM launchers!
      body.add(box(0.74, 0.36, 1.9, p.steelLight, 0, 0.15, 0));
      body.add(cyl(0.05, 0.38, 0.56, 4, p.steelLight, 0, 0.15, 1.2, Math.PI / 2, Math.PI / 4, 0));
      body.add(cyl(0.36, 0.42, 0.58, 8, p.factionArmor, 0, 0.58, 0.05));
      body.add(box(0.36, 0.22, 0.06, p.steelDark, 0, 0.62, 0.41)); // SPY-1 radar face
      const turret = new THREE.Group();
      turret.position.set(0, 0.44, 0.68);
      turret.add(box(0.32, 0.22, 0.38, p.whitePaint, 0, 0.08, 0, -0.45, 0, 0));
      turret.add(cyl(0.04, 0.04, 0.48, 6, p.redAlert, -0.08, 0.16, 0.12, Math.PI / 2 - 0.45, 0, 0));
      turret.add(cyl(0.04, 0.04, 0.48, 6, p.redAlert, 0.08, 0.16, 0.12, Math.PI / 2 - 0.45, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'dolphin': {
      // Sculpted 3D Armed Sonic Dolphin!
      const skinMat = new THREE.MeshStandardMaterial({ color: 0x6ea4bf, metalness: 0.25, roughness: 0.28 });
      const dBody = sphere(0.24, skinMat, 0, 0.14, 0, 12);
      dBody.scale.set(0.82, 0.72, 2.2);
      body.add(dBody);
      body.add(box(0.05, 0.24, 0.18, skinMat, 0, 0.32, -0.05, -0.35, 0, 0)); // Dorsal fin
      body.add(box(0.42, 0.04, 0.16, skinMat, 0, 0.14, -0.56)); // Tail fluke
      // Sonic emitter saddle
      body.add(box(0.26, 0.14, 0.24, p.factionArmor, 0, 0.28, 0.12));
      body.add(sphere(0.09, p.glowCyan, 0, 0.36, 0.24, 8));
      break;
    }

    case 'carrier': {
      // COLOSSAL 3D AIRCRAFT CARRIER WITH PAINTED FLIGHT DECK + STARBOARD ISLAND + 3 PARKED MINI JETS!!
      body.add(box(1.15, 0.44, 2.55, p.steelDark, 0, 0.16, 0));
      const deckMat = new THREE.MeshStandardMaterial({ map: textures.carrierDeckTex, roughness: 0.72, metalness: 0.2 });
      const deck = box(1.36, 0.1, 2.72, deckMat, 0, 0.44, 0);
      body.add(deck);
      // Starboard control island tower + spinning radar
      body.add(box(0.32, 0.62, 0.72, p.factionArmor, 0.48, 0.76, -0.15));
      body.add(box(0.34, 0.16, 0.32, p.glassCyan, 0.48, 0.94, 0.05));
      const radar = box(0.36, 0.08, 0.05, p.whitePaint, 0.48, 1.24, -0.15);
      body.add(radar);
      rig.spinners.push({ obj: radar, axis: 'y', speed: 1.8 });
      // 3 parked mini Hornet fighter jets on the flight deck!
      for (const jz of [-0.65, 0.05, 0.72]) {
        const jet = new THREE.Group();
        jet.position.set(-0.22, 0.54, jz);
        jet.add(box(0.08, 0.06, 0.36, p.steelLight, 0, 0, 0));
        jet.add(box(0.34, 0.025, 0.12, p.factionArmor, 0, 0, -0.02));
        body.add(jet);
      }
      break;
    }

    case 'typhoon_sub': {
      // Soviet Typhoon Attack Submarine
      const hull = cyl(0.28, 0.28, 1.85, 14, p.steelDark, 0, 0.06, 0, Math.PI / 2, 0, 0);
      hull.scale.set(1.1, 1, 0.75);
      body.add(hull);
      body.add(sphere(0.28, p.steelDark, 0, 0.06, 0.92, 12));
      // Conning tower sail + diving planes
      body.add(box(0.22, 0.36, 0.54, p.factionDark, 0, 0.32, 0.2));
      body.add(box(0.68, 0.04, 0.14, p.steelMid, 0, 0.36, 0.24));
      body.add(cyl(0.02, 0.02, 0.25, 6, p.steelLight, 0, 0.62, 0.24)); // Periscope
      break;
    }

    case 'sea_scorpion': {
      // Fast Soviet Sea Scorpion Gunboat
      body.add(box(0.62, 0.28, 1.48, p.factionArmor, 0, 0.12, 0));
      body.add(cyl(0.04, 0.31, 0.45, 4, p.factionArmor, 0, 0.12, 0.94, Math.PI / 2, Math.PI / 4, 0));
      body.add(box(0.42, 0.32, 0.48, p.steelDark, 0, 0.4, -0.2));
      const turret = new THREE.Group();
      turret.position.set(0, 0.36, 0.36);
      turret.add(cyl(0.18, 0.22, 0.18, 8, p.steelMid, 0, 0, 0));
      turret.add(cyl(0.03, 0.036, 0.55, 6, p.gunmetal, -0.06, 0.1, 0.24, Math.PI / 2 - 0.38, 0, 0));
      turret.add(cyl(0.03, 0.036, 0.55, 6, p.gunmetal, 0.06, 0.1, 0.24, Math.PI / 2 - 0.38, 0, 0));
      body.add(turret);
      rig.turret = turret;
      break;
    }

    case 'giant_squid': {
      // Deep-sea Crimson Giant Squid Kraken!
      const squidMat = new THREE.MeshStandardMaterial({ color: 0xb71c4a, roughness: 0.35, metalness: 0.15 });
      const head = sphere(0.32, squidMat, 0, 0.2, 0.25, 14);
      head.scale.set(0.95, 0.85, 1.5);
      body.add(head);
      body.add(sphere(0.07, p.glowAmber, -0.18, 0.26, 0.52, 8));
      body.add(sphere(0.07, p.glowAmber, 0.18, 0.26, 0.52, 8));
      for (let i = 0; i < 6; i++) {
        const a = (i - 2.5) * 0.28;
        body.add(cyl(0.03, 0.07, 0.85, 6, squidMat, Math.sin(a) * 0.32, 0.1, -0.45, Math.PI / 2, a, 0));
      }
      break;
    }

    case 'dreadnought': {
      // COLOSSAL SOVIET DREADNOUGHT WITH TWIN MASSIVE BALLISTIC CRUISE MISSILE SILOS!!
      body.add(box(1.06, 0.44, 2.45, p.steelDark, 0, 0.16, 0));
      body.add(cyl(0.06, 0.52, 0.62, 4, p.steelDark, 0, 0.16, 1.5, Math.PI / 2, Math.PI / 4, 0));
      // Twin armored Soviet bridge towers
      body.add(box(0.84, 0.46, 0.52, p.factionArmor, 0, 0.58, 0.62));
      body.add(box(0.76, 0.16, 0.12, p.glass, 0, 0.68, 0.86));
      // TWO GIANT ANGLED CRUISE MISSILE LAUNCH SILOS + RED-NOSE ROCKETS!
      for (const sx of [-0.28, 0.28]) {
        const silo = new THREE.Group();
        silo.position.set(sx, 0.62, -0.35);
        silo.rotation.x = -0.52;
        silo.add(box(0.38, 0.36, 1.15, p.steelMid, 0, 0, 0));
        silo.add(cyl(0.14, 0.16, 1.18, 12, p.whitePaint, 0, 0.16, 0.1, Math.PI / 2, 0, 0));
        silo.add(cyl(0.02, 0.14, 0.38, 12, p.redAlert, 0, 0.16, 0.86, Math.PI / 2, 0, 0));
        body.add(silo);
      }
      break;
    }

    default: {
      addTrackPod(body, -0.38, 0.16, 0, 0.18, 0.24, 1.0, p);
      addTrackPod(body, 0.38, 0.16, 0, 0.18, 0.24, 1.0, p);
      body.add(box(0.65, 0.25, 1.0, p.factionArmor, 0, 0.28, 0));
      break;
    }
  }

  return rig;
}
