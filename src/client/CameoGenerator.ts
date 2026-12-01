import * as THREE from 'three';
import { BUILDINGS, UNITS } from '../shared/catalog';
import type { CampId } from '../shared/types';
import { createBuildingModel } from './models/BuildingModels';
import { createUnitModel } from './models/UnitModels';

// ============================================================
// Offscreen 3D Studio Cameo Portrait Renderer
// Renders real 3D thumbnails of every Building & Unit for Sidebar & Codex!
// ============================================================

class CameoPortraitGenerator {
  private cache = new Map<string, string>();
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;

  private ensureInit(): boolean {
    if (this.renderer) return true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 92;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.renderer.setSize(128, 92, false);
      this.renderer.setPixelRatio(1);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;

      this.scene = new THREE.Scene();

      // Dramatic military studio 3-point lighting
      const hemi = new THREE.HemisphereLight(0xd8ecff, 0x3b3530, 1.0);
      this.scene.add(hemi);
      const key = new THREE.DirectionalLight(0xfff5e0, 2.2);
      key.position.set(6, 10, 7);
      this.scene.add(key);
      const rim = new THREE.DirectionalLight(0x4fc3f7, 0.9);
      rim.position.set(-7, 5, -6);
      this.scene.add(rim);

      this.camera = new THREE.OrthographicCamera(-2, 2, 1.44, -1.44, 0.1, 60);
      return true;
    } catch {
      return false;
    }
  }

  public getCameo(defId: string, houseColorHex: string, camp?: CampId): string | null {
    const key = `${defId}_${houseColorHex}_${camp ?? ''}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    if (!this.ensureInit() || !this.renderer || !this.scene || !this.camera) return null;

    let model: THREE.Object3D | null = null;
    if (BUILDINGS[defId]) {
      model = createBuildingModel(defId, houseColorHex, camp).root;
    } else if (UNITS[defId]) {
      const rig = createUnitModel(defId, houseColorHex, 'temperate');
      model = rig.root;
    }
    if (!model) return null;

    // Slight heroic 3/4 rotation
    model.rotation.y = Math.PI * 0.12;
    this.scene.add(model);

    // Auto-frame bounding box nicely!
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.7);
    const halfH = maxDim * 0.72;
    const aspect = 128 / 92;
    this.camera.left = -halfH * aspect;
    this.camera.right = halfH * aspect;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.position.set(center.x + 8, center.y + 7.2, center.z + 8);
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();

    this.renderer.setClearColor(0x131820, 1);
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    this.scene.remove(model);
    this.cache.set(key, dataUrl);
    return dataUrl;
  }
}

export const cameoGenerator = new CameoPortraitGenerator();
