import * as THREE from 'three';
import type { MapDef, TileData } from '../../shared/types';
import { textures } from './TextureFactory';

// ============================================================
// Realistic 3D Terrain, Water, Bridges, Trees, Ore/Gems & Soft Fog
// ============================================================

export function createTree3D(theme: MapDef['theme'], scale = 1): THREE.Group {
  const g = new THREE.Group();

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92, metalness: 0.02 });

  if (theme === 'snow') {
    // Tall snow-laden alpine conifer with 4 layered bough tiers
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.45, 7), trunkMat);
    trunk.position.y = 0.22;
    trunk.castShadow = true;
    g.add(trunk);

    const pineMat = new THREE.MeshStandardMaterial({ color: 0x1e4d38, roughness: 0.85 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf4fc, roughness: 0.62, metalness: 0.05 });

    const tiers = [
      { y: 0.62, r: 0.44, h: 0.56 },
      { y: 1.0, r: 0.35, h: 0.5 },
      { y: 1.32, r: 0.25, h: 0.42 },
      { y: 1.58, r: 0.14, h: 0.32 },
    ];
    for (const t of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 8), pineMat);
      cone.position.y = t.y;
      cone.castShadow = true;
      cone.receiveShadow = true;
      g.add(cone);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.82, t.h * 0.52, 8), snowMat);
      cap.position.y = t.y + t.h * 0.27;
      cap.castShadow = true;
      g.add(cap);
    }
  } else if (theme === 'desert' || theme === 'island') {
    // Curved segmented tropical / oasis palm tree
    const segs = 4;
    for (let i = 0; i < segs; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.075 - i * 0.01, 0.095 - i * 0.01, 0.34, 7), trunkMat);
      seg.position.set(i * 0.04, 0.17 + i * 0.31, i * 0.02);
      seg.rotation.z = -0.09 * (i + 1);
      seg.castShadow = true;
      g.add(seg);
    }
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.78, side: THREE.DoubleSide });
    const topX = 0.14;
    const topY = 1.38;
    const topZ = 0.07;
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.72, 4), frondMat);
      frond.scale.set(1, 1, 0.22);
      frond.position.set(topX + Math.cos(ang) * 0.32, topY - 0.04, topZ + Math.sin(ang) * 0.32);
      frond.rotation.y = -ang + Math.PI / 2;
      frond.rotation.x = Math.PI * 0.58;
      frond.castShadow = true;
      g.add(frond);
    }
  } else {
    // Lush multi-cluster broadleaf oak tree
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 0.56, 7), trunkMat);
    trunk.position.y = 0.28;
    trunk.castShadow = true;
    g.add(trunk);

    const leafMats = [
      new THREE.MeshStandardMaterial({ color: 0x235927, roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: 0x2e7332, roughness: 0.84 }),
      new THREE.MeshStandardMaterial({ color: 0x3e8c40, roughness: 0.82 }),
    ];
    const clusters = [
      { x: 0, y: 0.92, z: 0, r: 0.42, m: 1 },
      { x: -0.24, y: 0.76, z: 0.16, r: 0.3, m: 0 },
      { x: 0.24, y: 0.78, z: -0.14, r: 0.31, m: 0 },
      { x: 0.12, y: 1.05, z: 0.16, r: 0.26, m: 2 },
      { x: -0.12, y: 0.96, z: -0.18, r: 0.27, m: 2 },
    ];
    for (const c of clusters) {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(c.r, 1), leafMats[c.m]);
      puff.position.set(c.x, c.y, c.z);
      puff.castShadow = true;
      puff.receiveShadow = true;
      g.add(puff);
    }
  }

  g.scale.setScalar(scale);
  return g;
}

export class Terrain3D {
  public group = new THREE.Group();
  private mapDef: MapDef;
  private tiles: TileData[];
  private waterMesh: THREE.Mesh;
  private bridgeMap = new Map<number, THREE.Group>();
  private oreGoldInst: THREE.InstancedMesh;
  private oreGemInst: THREE.InstancedMesh;
  private scorchInst: THREE.InstancedMesh;
  private fogMesh: THREE.Mesh;
  private fogData: Uint8Array;
  private fogTexture: THREE.DataTexture;
  private oreIndices: number[] = [];

  constructor(mapDef: MapDef, tiles: TileData[]) {
    this.mapDef = mapDef;
    this.tiles = tiles;
    textures.init();

    // 1. Continuous Sculpted Ground Mesh
    const groundMesh = this.buildGroundMesh();
    this.group.add(groundMesh);

    // 2. Animated Translucent Shimmering Water Plane
    const waterGeo = new THREE.PlaneGeometry(mapDef.width + 2, mapDef.height + 2);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: mapDef.theme === 'snow' ? 0x16557d : mapDef.theme === 'desert' ? 0x1e7d8c : 0x126191,
      bumpMap: textures.waterBumpTex,
      bumpScale: 0.09,
      metalness: 0.42,
      roughness: 0.15,
      transparent: true,
      opacity: 0.84,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.set(mapDef.width / 2, -0.22, mapDef.height / 2);
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    // 3. 3D Steel-Truss Bridges
    this.buildBridges();

    // 4. 3D Trees across the battlefield
    this.buildTrees();

    // 5. 3D Instanced Gold Ore Nuggets & Glowing Gem Crystals
    const maxOre = tiles.length;
    const goldGeo = new THREE.DodecahedronGeometry(0.18, 0);
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffca28,
      emissive: 0x7c4a00,
      emissiveIntensity: 0.35,
      metalness: 0.82,
      roughness: 0.22,
    });
    this.oreGoldInst = new THREE.InstancedMesh(goldGeo, goldMat, maxOre * 2);
    this.oreGoldInst.castShadow = true;
    this.oreGoldInst.receiveShadow = true;
    this.group.add(this.oreGoldInst);

    const gemGeo = new THREE.OctahedronGeometry(0.2, 0);
    gemGeo.scale(0.85, 1.45, 0.85);
    const gemMat = new THREE.MeshStandardMaterial({
      color: 0xe040fb,
      emissive: 0x7c4dff,
      emissiveIntensity: 0.85,
      metalness: 0.35,
      roughness: 0.12,
    });
    this.oreGemInst = new THREE.InstancedMesh(gemGeo, gemMat, maxOre * 2);
    this.oreGemInst.castShadow = true;
    this.group.add(this.oreGemInst);

    // 6. Scorch Craters Instanced Mesh
    const scorchGeo = new THREE.CircleGeometry(0.42, 12);
    scorchGeo.rotateX(-Math.PI / 2);
    const scorchMat = new THREE.MeshBasicMaterial({
      color: 0x141210,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.scorchInst = new THREE.InstancedMesh(scorchGeo, scorchMat, 800);
    this.scorchInst.count = 0;
    this.group.add(this.scorchInst);

    this.refreshDynamicTiles();

    // 7. Smooth High-Res Fog of War Overlay Plane (Linear-filtered soft shroud!)
    this.fogData = new Uint8Array(mapDef.width * mapDef.height * 4);
    this.fogTexture = new THREE.DataTexture(this.fogData, mapDef.width, mapDef.height, THREE.RGBAFormat);
    this.fogTexture.magFilter = THREE.LinearFilter;
    this.fogTexture.minFilter = THREE.LinearFilter;
    this.fogTexture.needsUpdate = true;

    const fogGeo = new THREE.PlaneGeometry(mapDef.width, mapDef.height);
    fogGeo.rotateX(-Math.PI / 2);
    const fogMat = new THREE.MeshBasicMaterial({
      map: this.fogTexture,
      transparent: true,
      depthWrite: false,
    });
    this.fogMesh = new THREE.Mesh(fogGeo, fogMat);
    this.fogMesh.position.set(mapDef.width / 2, 2.3, mapDef.height / 2);
    this.fogMesh.renderOrder = 25;
    this.group.add(this.fogMesh);
  }

  private buildGroundMesh(): THREE.Mesh {
    const w = this.mapDef.width;
    const h = this.mapDef.height;
    const geo = new THREE.PlaneGeometry(w, h, w, h);
    geo.rotateX(-Math.PI / 2);
    geo.translate(w / 2, 0, h / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const tx = Math.max(0, Math.min(w - 1, Math.floor(vx - 0.001)));
      const ty = Math.max(0, Math.min(h - 1, Math.floor(vz - 0.001)));
      const tile = this.tiles[ty * w + tx];

      // Subtle organic relief + real height differences for water & cliffs
      const noise = Math.sin(vx * 0.55) * Math.cos(vz * 0.55) * 0.05 + Math.sin(vx * 1.3 + vz * 1.1) * 0.025;
      let y = noise;
      if (tile.terrain === 'deep_water') y = -0.95 + noise;
      else if (tile.terrain === 'water') y = -0.45 + noise * 0.5;
      else if (tile.terrain === 'bridge') y = -0.65; // riverbed underneath bridge
      else if (tile.terrain === 'cliff') y = 1.25 + Math.abs(noise) * 3.5;
      else if (tile.terrain === 'road') y = 0.02;

      pos.setY(i, y);

      // Rich natural vertex shading per terrain
      const n2 = (Math.sin(vx * 0.8 + vz * 0.6) * 0.5 + 0.5) * 0.08;
      if (tile.terrain === 'snow') {
        col.setRGB(0.84 + n2, 0.89 + n2, 0.94 + n2 * 0.6);
      } else if (tile.terrain === 'grass') {
        col.setRGB(0.28 + n2, 0.48 + n2 * 1.1, 0.21 + n2 * 0.5);
      } else if (tile.terrain === 'sand') {
        col.setRGB(0.76 + n2, 0.64 + n2, 0.41 + n2 * 0.7);
      } else if (tile.terrain === 'urban') {
        col.setRGB(0.39 + n2 * 0.5, 0.42 + n2 * 0.5, 0.45 + n2 * 0.5);
      } else if (tile.terrain === 'road') {
        col.setRGB(0.21, 0.23, 0.26);
      } else if (tile.terrain === 'cliff') {
        col.setRGB(0.42 + n2, 0.37 + n2, 0.33 + n2);
      } else if (tile.terrain === 'water' || tile.terrain === 'bridge') {
        col.setRGB(0.34, 0.44, 0.42);
      } else {
        col.setRGB(0.11, 0.22, 0.32);
      }

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.groundDetailTex,
      roughness: 0.92,
      metalness: 0.04,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildBridges(): void {
    const w = this.mapDef.width;
    const h = this.mapDef.height;
    const deckMat = textures.getPalette('#607d8b').concrete;
    const railMat = textures.getPalette('#607d8b').steelMid;
    const pierMat = textures.getPalette('#607d8b').concreteDark;

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const idx = ty * w + tx;
        const tile = this.tiles[idx];
        if (tile.terrain !== 'bridge') continue;

        const bg = new THREE.Group();
        bg.position.set(tx + 0.5, 0.08, ty + 0.5);

        // Reinforced concrete bridge slab
        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.14, 1.02), deckMat);
        deck.receiveShadow = true;
        deck.castShadow = true;
        bg.add(deck);

        // Underwater support pillar every other tile
        if ((tx + ty) % 2 === 0) {
          const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.1, 8), pierMat);
          pier.position.y = -0.55;
          bg.add(pier);
        }

        // Steel truss guardrails along edges touching water
        const leftWater = tx > 0 && this.tiles[ty * w + (tx - 1)].terrain !== 'bridge';
        const rightWater = tx < w - 1 && this.tiles[ty * w + (tx + 1)].terrain !== 'bridge';
        const topWater = ty > 0 && this.tiles[(ty - 1) * w + tx].terrain !== 'bridge';
        const botWater = ty < h - 1 && this.tiles[(ty + 1) * w + tx].terrain !== 'bridge';

        if (leftWater) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 1.0), railMat);
          r.position.set(-0.46, 0.16, 0);
          bg.add(r);
        }
        if (rightWater) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 1.0), railMat);
          r.position.set(0.46, 0.16, 0);
          bg.add(r);
        }
        if (topWater) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.08), railMat);
          r.position.set(0, 0.16, -0.46);
          bg.add(r);
        }
        if (botWater) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.08), railMat);
          r.position.set(0, 0.16, 0.46);
          bg.add(r);
        }

        this.bridgeMap.set(idx, bg);
        this.group.add(bg);
      }
    }
  }

  private buildTrees(): void {
    const w = this.mapDef.width;
    const h = this.mapDef.height;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const tile = this.tiles[ty * w + tx];
        if (!tile.tree) continue;
        const scale = 0.85 + (((tx * 37 + ty * 17) % 10) / 25);
        const tree = createTree3D(this.mapDef.theme, scale);
        tree.position.set(tx + 0.5, 0, ty + 0.5);
        tree.rotation.y = ((tx * 13 + ty * 29) % 360) * (Math.PI / 180);
        this.group.add(tree);
      }
    }
  }

  public refreshDynamicTiles(): void {
    const w = this.mapDef.width;
    const h = this.mapDef.height;
    const dummy = new THREE.Object3D();
    let gCount = 0;
    let gemCount = 0;
    let scorchCount = 0;

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const idx = ty * w + tx;
        const tile = this.tiles[idx];

        // Update destroyed bridges
        const br = this.bridgeMap.get(idx);
        if (br) br.visible = tile.bridgeIntact !== false;

        // Update 3D Ore & Gem crystal clusters
        if (tile.ore > 3) {
          const s = 0.45 + (tile.ore / 100) * 0.7;
          for (let k = 0; k < 2; k++) {
            const ox = k === 0 ? -0.2 : 0.2;
            const oz = k === 0 ? -0.15 : 0.18;
            dummy.position.set(tx + 0.5 + ox, 0.09 * s, ty + 0.5 + oz);
            dummy.rotation.set(k * 0.4, (tx * 17 + ty * 31 + k * 2) % 6, k * 0.3);
            dummy.scale.setScalar(s * (k === 0 ? 1.0 : 0.78));
            dummy.updateMatrix();
            if (tile.isGem) {
              this.oreGemInst.setMatrixAt(gemCount++, dummy.matrix);
            } else {
              this.oreGoldInst.setMatrixAt(gCount++, dummy.matrix);
            }
          }
        }

        // Scorch craters
        if ((tile.scorch ?? 0) > 0.15 && scorchCount < 800) {
          dummy.position.set(tx + 0.5, 0.04, ty + 0.5);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0.65 + (tile.scorch ?? 0.3) * 0.6);
          dummy.updateMatrix();
          this.scorchInst.setMatrixAt(scorchCount++, dummy.matrix);
        }
      }
    }

    this.oreGoldInst.count = gCount;
    this.oreGoldInst.instanceMatrix.needsUpdate = true;
    this.oreGemInst.count = gemCount;
    this.oreGemInst.instanceMatrix.needsUpdate = true;
    this.scorchInst.count = scorchCount;
    this.scorchInst.instanceMatrix.needsUpdate = true;
  }

  public updateWaterAndFog(
    timeSec: number,
    fogEnabled: boolean,
    showAll: boolean,
    fogExplored: Uint8Array | null,
    fogVisible: Uint8Array | null
  ): void {
    // Animate sparkling ocean waves!
    textures.waterBumpTex.offset.set(timeSec * 0.04, timeSec * 0.028);

    if (!fogEnabled || showAll || !fogExplored || !fogVisible) {
      this.fogMesh.visible = false;
      return;
    }

    this.fogMesh.visible = true;
    const w = this.mapDef.width;
    const h = this.mapDef.height;
    const data = this.fogData;
    for (let y = 0; y < h; y++) {
      // PlaneGeometry UV flips Y relative to Z, invert row when writing DataTexture
      const srcRow = (h - 1 - y) * w;
      const dstRow = y * w;
      for (let x = 0; x < w; x++) {
        const sIdx = srcRow + x;
        const dIdx = (dstRow + x) * 4;
        const vis = fogVisible[sIdx];
        const exp = fogExplored[sIdx];
        data[dIdx] = 5;
        data[dIdx + 1] = 8;
        data[dIdx + 2] = 14;
        data[dIdx + 3] = vis ? 0 : exp ? 112 : 246;
      }
    }
    this.fogTexture.needsUpdate = true;
  }
}
