import * as THREE from 'three';

// ============================================================
// Procedural PBR Texture & Material Library for Red Alert 2 HD 3D
// ============================================================

export interface MaterialPalette {
  factionArmor: THREE.MeshStandardMaterial;
  factionDark: THREE.MeshStandardMaterial;
  factionCloth: THREE.MeshStandardMaterial;
  steelLight: THREE.MeshStandardMaterial;
  steelMid: THREE.MeshStandardMaterial;
  steelDark: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  tracks: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  glassCyan: THREE.MeshStandardMaterial;
  sandbag: THREE.MeshStandardMaterial;
  olive: THREE.MeshStandardMaterial;
  khaki: THREE.MeshStandardMaterial;
  coatBrown: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  hairDark: THREE.MeshStandardMaterial;
  hairBlonde: THREE.MeshStandardMaterial;
  whitePaint: THREE.MeshStandardMaterial;
  yellowPaint: THREE.MeshStandardMaterial;
  redAlert: THREE.MeshStandardMaterial;
  glowCyan: THREE.MeshStandardMaterial;
  glowBlue: THREE.MeshStandardMaterial;
  glowGreen: THREE.MeshStandardMaterial;
  glowAmber: THREE.MeshStandardMaterial;
  glowRed: THREE.MeshStandardMaterial;
  glowPurple: THREE.MeshStandardMaterial;
  ironCurtain: THREE.MeshStandardMaterial;
  urbanFacade: THREE.MeshStandardMaterial;
  urbanFacadeLit: THREE.MeshStandardMaterial;
}

class TextureLibrary {
  public armorTex!: THREE.CanvasTexture;
  public armorBump!: THREE.CanvasTexture;
  public concreteTex!: THREE.CanvasTexture;
  public concreteBump!: THREE.CanvasTexture;
  public hazardTex!: THREE.CanvasTexture;
  public tracksTex!: THREE.CanvasTexture;
  public urbanTex!: THREE.CanvasTexture;
  public urbanLitTex!: THREE.CanvasTexture;
  public waterBumpTex!: THREE.CanvasTexture;
  public groundDetailTex!: THREE.CanvasTexture;
  public kirovDecalTex!: THREE.CanvasTexture;
  public carrierDeckTex!: THREE.CanvasTexture;
  public helipadTex!: THREE.CanvasTexture;
  public hospitalCrossTex!: THREE.CanvasTexture;

  private sharedMats: Omit<MaterialPalette, 'factionArmor' | 'factionDark' | 'factionCloth'> | null = null;
  private factionCache = new Map<string, MaterialPalette>();
  private initialized = false;

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.armorTex = this.makeArmorTexture(false);
    this.armorBump = this.makeArmorTexture(true);
    this.concreteTex = this.makeConcreteTexture(false);
    this.concreteBump = this.makeConcreteTexture(true);
    this.hazardTex = this.makeHazardTexture();
    this.tracksTex = this.makeTracksTexture();
    this.urbanTex = this.makeUrbanFacadeTexture(false);
    this.urbanLitTex = this.makeUrbanFacadeTexture(true);
    this.waterBumpTex = this.makeWaterBumpTexture();
    this.groundDetailTex = this.makeGroundDetailTexture();
    this.kirovDecalTex = this.makeKirovDecalTexture();
    this.carrierDeckTex = this.makeCarrierDeckTexture();
    this.helipadTex = this.makeHelipadTexture();
    this.hospitalCrossTex = this.makeHospitalCrossTexture();

    this.sharedMats = {
      steelLight: new THREE.MeshStandardMaterial({
        color: 0xaab4be,
        map: this.armorTex,
        bumpMap: this.armorBump,
        bumpScale: 0.03,
        metalness: 0.62,
        roughness: 0.36,
      }),
      steelMid: new THREE.MeshStandardMaterial({
        color: 0x6c7782,
        map: this.armorTex,
        bumpMap: this.armorBump,
        bumpScale: 0.04,
        metalness: 0.68,
        roughness: 0.42,
      }),
      steelDark: new THREE.MeshStandardMaterial({
        color: 0x3b434c,
        map: this.armorTex,
        bumpMap: this.armorBump,
        bumpScale: 0.04,
        metalness: 0.72,
        roughness: 0.45,
      }),
      gunmetal: new THREE.MeshStandardMaterial({
        color: 0x262c33,
        metalness: 0.85,
        roughness: 0.3,
      }),
      concrete: new THREE.MeshStandardMaterial({
        color: 0x9fa3a6,
        map: this.concreteTex,
        bumpMap: this.concreteBump,
        bumpScale: 0.05,
        metalness: 0.08,
        roughness: 0.86,
      }),
      concreteDark: new THREE.MeshStandardMaterial({
        color: 0x63686d,
        map: this.concreteTex,
        bumpMap: this.concreteBump,
        bumpScale: 0.06,
        metalness: 0.1,
        roughness: 0.88,
      }),
      hazard: new THREE.MeshStandardMaterial({
        map: this.hazardTex,
        metalness: 0.2,
        roughness: 0.55,
      }),
      tracks: new THREE.MeshStandardMaterial({
        color: 0x2a2d30,
        map: this.tracksTex,
        bumpMap: this.tracksTex,
        bumpScale: 0.08,
        metalness: 0.45,
        roughness: 0.75,
      }),
      copper: new THREE.MeshStandardMaterial({
        color: 0xd07a42,
        metalness: 0.86,
        roughness: 0.25,
      }),
      brass: new THREE.MeshStandardMaterial({
        color: 0xd9b24c,
        metalness: 0.82,
        roughness: 0.28,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: 0x1a3346,
        metalness: 0.9,
        roughness: 0.1,
        emissive: 0x0a1c2a,
        emissiveIntensity: 0.5,
      }),
      glassCyan: new THREE.MeshStandardMaterial({
        color: 0x80e8ff,
        metalness: 0.25,
        roughness: 0.08,
        transparent: true,
        opacity: 0.78,
        emissive: 0x00b0ff,
        emissiveIntensity: 0.75,
      }),
      sandbag: new THREE.MeshStandardMaterial({
        color: 0xc2a878,
        bumpMap: this.concreteBump,
        bumpScale: 0.05,
        metalness: 0.0,
        roughness: 0.95,
      }),
      olive: new THREE.MeshStandardMaterial({ color: 0x4b5d3b, metalness: 0.05, roughness: 0.82 }),
      khaki: new THREE.MeshStandardMaterial({ color: 0x8e8362, metalness: 0.05, roughness: 0.82 }),
      coatBrown: new THREE.MeshStandardMaterial({ color: 0x6b5340, metalness: 0.05, roughness: 0.85 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xe6b995, metalness: 0.0, roughness: 0.7 }),
      hairDark: new THREE.MeshStandardMaterial({ color: 0x261d17, metalness: 0.0, roughness: 0.8 }),
      hairBlonde: new THREE.MeshStandardMaterial({ color: 0xd6b15c, metalness: 0.05, roughness: 0.65 }),
      whitePaint: new THREE.MeshStandardMaterial({ color: 0xebeff4, map: this.armorTex, metalness: 0.22, roughness: 0.45 }),
      yellowPaint: new THREE.MeshStandardMaterial({ color: 0xf4be2a, map: this.armorTex, metalness: 0.3, roughness: 0.42 }),
      redAlert: new THREE.MeshStandardMaterial({ color: 0xd92525, map: this.armorTex, metalness: 0.35, roughness: 0.4 }),
      glowCyan: new THREE.MeshStandardMaterial({
        color: 0xd8f8ff,
        emissive: 0x00e5ff,
        emissiveIntensity: 2.2,
        metalness: 0.1,
        roughness: 0.12,
      }),
      glowBlue: new THREE.MeshStandardMaterial({
        color: 0xaad4ff,
        emissive: 0x2979ff,
        emissiveIntensity: 2.0,
        metalness: 0.15,
        roughness: 0.15,
      }),
      glowGreen: new THREE.MeshStandardMaterial({
        color: 0xc8ff80,
        emissive: 0x64dd17,
        emissiveIntensity: 2.1,
        metalness: 0.1,
        roughness: 0.2,
      }),
      glowAmber: new THREE.MeshStandardMaterial({
        color: 0xffe49e,
        emissive: 0xff8f00,
        emissiveIntensity: 1.9,
        metalness: 0.15,
        roughness: 0.25,
      }),
      glowRed: new THREE.MeshStandardMaterial({
        color: 0xff8a80,
        emissive: 0xff1744,
        emissiveIntensity: 2.2,
        metalness: 0.2,
        roughness: 0.2,
      }),
      glowPurple: new THREE.MeshStandardMaterial({
        color: 0xea80fc,
        emissive: 0xaa00ff,
        emissiveIntensity: 2.0,
        metalness: 0.2,
        roughness: 0.2,
      }),
      ironCurtain: new THREE.MeshStandardMaterial({
        color: 0x3b0408,
        emissive: 0xc6001c,
        emissiveIntensity: 1.4,
        metalness: 0.9,
        roughness: 0.22,
      }),
      urbanFacade: new THREE.MeshStandardMaterial({
        map: this.urbanTex,
        bumpMap: this.concreteBump,
        bumpScale: 0.04,
        roughness: 0.78,
        metalness: 0.1,
      }),
      urbanFacadeLit: new THREE.MeshStandardMaterial({
        map: this.urbanLitTex,
        emissiveMap: this.urbanLitTex,
        emissive: 0xffc864,
        emissiveIntensity: 0.45,
        roughness: 0.72,
        metalness: 0.12,
      }),
    };
  }

  public getPalette(houseColorHex: string): MaterialPalette {
    this.init();
    const key = houseColorHex.toLowerCase();
    const cached = this.factionCache.get(key);
    if (cached) return cached;

    const baseCol = new THREE.Color(houseColorHex);
    const darkCol = baseCol.clone().multiplyScalar(0.55);

    const palette: MaterialPalette = {
      ...this.sharedMats!,
      factionArmor: new THREE.MeshStandardMaterial({
        color: baseCol,
        map: this.armorTex,
        bumpMap: this.armorBump,
        bumpScale: 0.035,
        metalness: 0.52,
        roughness: 0.38,
      }),
      factionDark: new THREE.MeshStandardMaterial({
        color: darkCol,
        map: this.armorTex,
        bumpMap: this.armorBump,
        bumpScale: 0.035,
        metalness: 0.58,
        roughness: 0.46,
      }),
      factionCloth: new THREE.MeshStandardMaterial({
        color: baseCol,
        metalness: 0.06,
        roughness: 0.82,
      }),
    };
    this.factionCache.set(key, palette);
    return palette;
  }

  private makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!];
  }

  private wrapTex(c: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  private makeArmorTexture(isBump: boolean): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = isBump ? '#808080' : '#dcdcdc';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle brushed steel grain
    for (let y = 0; y < 256; y += 2) {
      const v = isBump ? 120 + ((y * 17) % 16) : 210 + ((y * 13) % 24);
      ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
      ctx.fillRect(0, y, 256, 1);
    }

    // Panel grid seams
    ctx.strokeStyle = isBump ? '#303030' : '#8d9298';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 124, 124);
    ctx.strokeRect(130, 2, 124, 124);
    ctx.strokeRect(2, 130, 124, 124);
    ctx.strokeRect(130, 130, 124, 124);

    // Specular edge bevel
    ctx.strokeStyle = isBump ? '#c8c8c8' : '#f4f6f8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(5, 5, 118, 118);
    ctx.strokeRect(133, 5, 118, 118);
    ctx.strokeRect(5, 133, 118, 118);
    ctx.strokeRect(133, 133, 118, 118);

    // Corner rivets
    const rivets = [
      [14, 14], [114, 14], [14, 114], [114, 114],
      [142, 14], [242, 14], [142, 114], [242, 114],
      [14, 142], [114, 142], [14, 242], [114, 242],
      [142, 142], [242, 142], [142, 242], [242, 242],
    ];
    for (const [rx, ry] of rivets) {
      ctx.fillStyle = isBump ? '#e8e8e8' : '#b2b8be';
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    return this.wrapTex(c, 1, 1, !isBump);
  }

  private makeConcreteTexture(isBump: boolean): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = isBump ? '#808080' : '#cfd3d6';
    ctx.fillRect(0, 0, 256, 256);

    // Fine concrete speckle
    let seed = 918273;
    for (let i = 0; i < 4200; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const x = seed & 255;
      const y = (seed >> 8) & 255;
      const shade = isBump ? 95 + ((seed >> 16) % 70) : 175 + ((seed >> 16) % 55);
      ctx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Concrete slab expansion joints
    ctx.strokeStyle = isBump ? '#353535' : '#858a90';
    ctx.lineWidth = 2;
    for (let i = 0; i < 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    return this.wrapTex(c, 1, 1, !isBump);
  }

  private makeHazardTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(128, 128);
    ctx.fillStyle = '#f2b705';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#1b1d20';
    for (let i = -128; i < 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 16, 0);
      ctx.lineTo(i - 112, 128);
      ctx.lineTo(i - 128, 128);
      ctx.closePath();
      ctx.fill();
    }
    return this.wrapTex(c, 2, 1, true);
  }

  private makeTracksTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(128, 128);
    ctx.fillStyle = '#222529';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 12) {
      ctx.fillStyle = '#484e56';
      ctx.fillRect(4, y, 120, 6);
      ctx.fillStyle = '#151719';
      ctx.fillRect(0, y + 7, 128, 4);
    }
    return this.wrapTex(c, 1, 3, true);
  }

  private makeUrbanFacadeTexture(lit: boolean): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#9e9589';
    ctx.fillRect(0, 0, 256, 256);
    // Horizontal floor ledges
    for (let y = 0; y < 256; y += 42) {
      ctx.fillStyle = '#7c7469';
      ctx.fillRect(0, y, 256, 6);
      for (let x = 14; x < 246; x += 38) {
        ctx.fillStyle = '#4a453e';
        ctx.fillRect(x - 2, y + 10, 24, 24);
        const winLit = lit && ((x + y) % 3 !== 0);
        ctx.fillStyle = winLit ? '#ffdf88' : '#243544';
        ctx.fillRect(x, y + 12, 20, 20);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x + 2, y + 14, 7, 16);
      }
    }
    return this.wrapTex(c, 1, 1, true);
  }

  private makeWaterBumpTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      for (let x = 0; x < 256; x += 4) {
        const wave =
          Math.sin(x * 0.14 + y * 0.08) * 35 +
          Math.cos(x * 0.09 - y * 0.17) * 28 +
          Math.sin((x + y) * 0.22) * 18;
        const v = Math.max(0, Math.min(255, Math.round(128 + wave)));
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 4, 4);
      }
    }
    return this.wrapTex(c, 16, 16, false);
  }

  private makeGroundDetailTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    let seed = 424242;
    for (let i = 0; i < 6000; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const x = seed & 255;
      const y = (seed >> 8) & 255;
      const v = 215 + ((seed >> 16) % 40);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 3, 2);
    }
    return this.wrapTex(c, 22, 22, true);
  }

  private makeKirovDecalTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(512, 256);
    // Deep crimson Soviet balloon hull
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#c62828');
    grad.addColorStop(0.5, '#9e1717');
    grad.addColorStop(1, '#5d0d0d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);
    // Longitudinal golden fabric ribs
    ctx.strokeStyle = 'rgba(255, 202, 40, 0.55)';
    ctx.lineWidth = 4;
    for (let y = 32; y < 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    // Iconic White & Black Shark-Tooth Nose Art!
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.ellipse(420, 140, 62, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (let x = 365; x < 475; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 122);
      ctx.lineTo(x + 7, 144);
      ctx.lineTo(x + 14, 122);
      ctx.closePath();
      ctx.fill();
    }
    // Menacing shark eye
    ctx.fillStyle = '#ffeb3b';
    ctx.beginPath();
    ctx.arc(410, 92, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(414, 92, 6, 0, Math.PI * 2);
    ctx.fill();
    // Golden Soviet Star mid-hull
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', 220, 150);
    return this.wrapTex(c, 1, 1, true);
  }

  private makeCarrierDeckTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(512, 256);
    ctx.fillStyle = '#3b4248';
    ctx.fillRect(0, 0, 512, 256);
    // Deck steel plates
    ctx.strokeStyle = '#2d3338';
    ctx.lineWidth = 2;
    for (let x = 0; x < 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    // Runway centerline & angled landing deck markings
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 6;
    ctx.setLineDash([24, 16]);
    ctx.beginPath();
    ctx.moveTo(20, 128);
    ctx.lineTo(492, 128);
    ctx.stroke();
    ctx.setLineDash([]);
    // White edge lines
    ctx.strokeStyle = '#eceff1';
    ctx.lineWidth = 5;
    ctx.strokeRect(12, 24, 488, 208);
    // Runway number "99"
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px monospace';
    ctx.fillText('88', 48, 145);
    return this.wrapTex(c, 1, 1, true);
  }

  private makeHelipadTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#474f57';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 124px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', 128, 134);
    return this.wrapTex(c, 1, 1, true);
  }

  private makeHospitalCrossTexture(): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#f4f7fa';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#d32f2f';
    ctx.fillRect(98, 40, 60, 176);
    ctx.fillRect(40, 98, 176, 60);
    return this.wrapTex(c, 1, 1, true);
  }
}

export const textures = new TextureLibrary();
