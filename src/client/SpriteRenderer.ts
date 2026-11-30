import { BUILDINGS, UNITS } from '../shared/catalog';
import { HALF_TILE_H, HALF_TILE_W } from '../shared/constants';
import type { BuildingEntity, UnitEntity } from '../shared/types';

// ============================================================
// HD 2.5D Isometric Procedural Sprite Renderer
// Crisp multi-layer buildings, animated units, turrets, shadows & states
// ============================================================

export function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  height: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  strokeColor = 'rgba(0,0,0,0.45)'
): void {
  // Top diamond shifted up by height
  const ty = cy - height;

  // Left wall
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx, ty + ry);
  ctx.lineTo(cx - rx, ty);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Right wall
  ctx.beginPath();
  ctx.moveTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx, ty + ry);
  ctx.lineTo(cx + rx, ty);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();
  ctx.stroke();

  // Top roof
  ctx.beginPath();
  ctx.moveTo(cx, ty - ry);
  ctx.lineTo(cx + rx, ty);
  ctx.lineTo(cx, ty + ry);
  ctx.lineTo(cx - rx, ty);
  ctx.closePath();
  ctx.fillStyle = topColor;
  ctx.fill();
  ctx.stroke();
}

export function drawTree(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  theme: 'snow' | 'temperate' | 'desert' | 'urban' | 'island',
  timeSec: number,
  seed: number,
  alpha = 1
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const sway = Math.sin(timeSec * 1.8 + seed) * 1.4;

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(sx + 5, sy + 2, 11, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.fillStyle = '#5d4037';
  ctx.fillRect(sx - 2, sy - 11, 4, 12);

  if (theme === 'snow') {
    // Snow-dusted pine tree
    const layers = [
      { y: -10, w: 12, h: 12, c: '#2e5d46' },
      { y: -18, w: 9.5, h: 11, c: '#3a7055' },
      { y: -25, w: 6.5, h: 9, c: '#e3f2fd' },
    ];
    for (const l of layers) {
      ctx.beginPath();
      ctx.moveTo(sx + sway * 0.6, sy + l.y - l.h);
      ctx.lineTo(sx + l.w + sway * 0.3, sy + l.y);
      ctx.lineTo(sx - l.w + sway * 0.3, sy + l.y);
      ctx.closePath();
      ctx.fillStyle = l.c;
      ctx.fill();
    }
  } else if (theme === 'desert') {
    // Oasis palm
    ctx.strokeStyle = '#388e3c';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(sx + sway * 0.5, sy - 16);
      ctx.quadraticCurveTo(
        sx + Math.cos(a) * 9 + sway,
        sy - 21,
        sx + Math.cos(a) * 14 + sway,
        sy - 13 + Math.sin(a) * 4
      );
      ctx.stroke();
    }
  } else {
    // Lush multi-canopy oak/pine
    const shades = ['#1b5e20', '#2e7d32', '#43a047'];
    ctx.fillStyle = shades[0];
    ctx.beginPath();
    ctx.arc(sx - 4 + sway * 0.4, sy - 15, 8.5, 0, Math.PI * 2);
    ctx.arc(sx + 5 + sway * 0.4, sy - 14, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shades[1];
    ctx.beginPath();
    ctx.arc(sx + sway * 0.6, sy - 20, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shades[2];
    ctx.beginPath();
    ctx.arc(sx - 2 + sway * 0.7, sy - 22, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  b: BuildingEntity,
  sx: number,
  sy: number,
  houseColor: string,
  timeSec: number,
  selected: boolean
): void {
  const def = BUILDINGS[b.defId];
  if (!def) return;

  const scale = b.buildAnim;
  const rx = (b.width * HALF_TILE_W * 0.88) * scale;
  const ry = (b.height * HALF_TILE_H * 0.88) * scale;
  const ironActive = b.ironCurtainTimer > 0;
  const mainColor = ironActive ? '#4a0000' : houseColor;
  const steelTop = ironActive ? '#5c0000' : '#7a8792';
  const steelLeft = ironActive ? '#3d0000' : '#58646e';
  const steelRight = ironActive ? '#260000' : '#3e4750';

  ctx.save();

  // Selection diamond highlight
  if (selected) {
    ctx.strokeStyle = '#76ff03';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy - ry - 4);
    ctx.lineTo(sx + rx + 5, sy);
    ctx.lineTo(sx, sy + ry + 4);
    ctx.lineTo(sx - rx - 5, sy);
    ctx.closePath();
    ctx.stroke();
  }

  // Contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.moveTo(sx + 6, sy - ry + 2);
  ctx.lineTo(sx + rx + 10, sy + 4);
  ctx.lineTo(sx + 6, sy + ry + 6);
  ctx.lineTo(sx - rx + 2, sy + 4);
  ctx.closePath();
  ctx.fill();

  const style = def.visualStyle;

  if (style.startsWith('conyard')) {
    // Construction Yard: Concrete pad + main armored block + gantry crane + golden star/emblem!
    drawIsoBox(ctx, sx, sy, rx, ry, 10, '#606d75', '#49535a', '#353d42');
    drawIsoBox(ctx, sx - rx * 0.15, sy - 9, rx * 0.56, ry * 0.56, 22, mainColor, shadeHex(mainColor, -25), shadeHex(mainColor, -48));
    // Hazard stripes on right bay
    drawIsoBox(ctx, sx + rx * 0.28, sy - 8, rx * 0.32, ry * 0.32, 12, '#fbc02d', '#d9a404', '#9e7400');
    // Animated swinging crane arm
    const craneOsc = Math.sin(timeSec * 0.9 + b.id) * 6;
    ctx.strokeStyle = '#ffca28';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(sx + rx * 0.12, sy - 28);
    ctx.lineTo(sx + rx * 0.45 + craneOsc, sy - 46);
    ctx.lineTo(sx + rx * 0.45 + craneOsc, sy - 24);
    ctx.stroke();
    // Faction insignia on roof
    ctx.fillStyle = '#ffd700';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(style === 'conyard_china' ? '★' : style === 'conyard_soviet' ? '☭' : '✦', sx - rx * 0.15, sy - 26);
  } else if (style.startsWith('power_') || style === 'nuclear_reactor') {
    const isNuke = style === 'nuclear_reactor';
    drawIsoBox(ctx, sx, sy, rx, ry, isNuke ? 16 : 12, steelTop, steelLeft, steelRight);
    // Glowing turbine or nuclear dome
    const pulse = 0.72 + Math.sin(timeSec * 4 + b.id) * 0.28;
    const domeR = isNuke ? rx * 0.44 : rx * 0.34;
    const grad = ctx.createRadialGradient(sx - 4, sy - (isNuke ? 34 : 22), 2, sx, sy - (isNuke ? 28 : 18), domeR);
    grad.addColorStop(0, isNuke ? `rgba(180,255,80,${pulse})` : '#e0f7fa');
    grad.addColorStop(0.55, isNuke ? '#64dd17' : mainColor);
    grad.addColorStop(1, '#1b262c');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy - (isNuke ? 26 : 18), domeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Cooling chimney
    drawIsoBox(ctx, sx + rx * 0.35, sy - 10, rx * 0.2, ry * 0.2, isNuke ? 28 : 18, '#b0bec5', '#78909c', '#455a64');
  } else if (style === 'refinery') {
    drawIsoBox(ctx, sx, sy, rx, ry, 10, '#6d5e4f', '#52463a', '#3d332a');
    drawIsoBox(ctx, sx - rx * 0.22, sy - 9, rx * 0.45, ry * 0.55, 22, mainColor, shadeHex(mainColor, -28), shadeHex(mainColor, -50));
    // Glowing smelter chimney & ore chute
    drawIsoBox(ctx, sx + rx * 0.3, sy - 9, rx * 0.3, ry * 0.38, 14, '#ffb300', '#c67c00', '#8c5500');
    ctx.fillStyle = '#ff6d00';
    ctx.beginPath();
    ctx.arc(sx + rx * 0.3, sy - 24, 5 + Math.sin(timeSec * 6) * 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'barracks') {
    drawIsoBox(ctx, sx, sy, rx, ry, 16, mainColor, shadeHex(mainColor, -26), shadeHex(mainColor, -48));
    // Armored roof ridge & emblem
    drawIsoBox(ctx, sx, sy - 16, rx * 0.6, ry * 0.55, 10, '#cfd8dc', '#90a4ae', '#607d8b');
    ctx.fillStyle = '#fff176';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚔', sx, sy - 22);
  } else if (style === 'warfactory') {
    drawIsoBox(ctx, sx, sy, rx, ry, 18, steelTop, steelLeft, steelRight);
    drawIsoBox(ctx, sx - rx * 0.1, sy - 18, rx * 0.72, ry * 0.6, 12, mainColor, shadeHex(mainColor, -25), shadeHex(mainColor, -45));
    // Wide vehicle rollout bay door
    ctx.fillStyle = '#181c20';
    ctx.beginPath();
    ctx.moveTo(sx + 2, sy + ry * 0.72);
    ctx.lineTo(sx + rx * 0.65, sy + ry * 0.15);
    ctx.lineTo(sx + rx * 0.65, sy + ry * 0.15 - 12);
    ctx.lineTo(sx + 2, sy + ry * 0.72 - 12);
    ctx.closePath();
    ctx.fill();
  } else if (style === 'shipyard') {
    // Floating naval drydock
    drawIsoBox(ctx, sx, sy, rx, ry, 7, '#546e7a', '#37474f', '#263238');
    drawIsoBox(ctx, sx - rx * 0.3, sy - 7, rx * 0.28, ry * 0.6, 18, mainColor, shadeHex(mainColor, -25), shadeHex(mainColor, -45));
    drawIsoBox(ctx, sx + rx * 0.3, sy - 7, rx * 0.28, ry * 0.6, 14, '#78909c', '#546e7a', '#37474f');
  } else if (style === 'airforce_hq' || style === 'radar_soviet' || style === 'spy_satellite') {
    drawIsoBox(ctx, sx, sy, rx, ry, 13, steelTop, steelLeft, steelRight);
    drawIsoBox(ctx, sx - rx * 0.2, sy - 13, rx * 0.4, ry * 0.4, 14, mainColor, shadeHex(mainColor, -25), shadeHex(mainColor, -45));
    // Spinning radar dish!
    const dishAngle = timeSec * 2.2 + b.id;
    const dx = Math.cos(dishAngle) * 11;
    ctx.strokeStyle = '#e0f7fa';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(sx - rx * 0.2, sy - 33, Math.abs(dx) + 3, 7, 0.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.arc(sx - rx * 0.2, sy - 33, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'battle_lab' || style === 'cloning_vats' || style === 'ore_purifier' || style === 'industrial_plant' || style === 'service_depot') {
    drawIsoBox(ctx, sx, sy, rx, ry, 14, steelTop, steelLeft, steelRight);
    drawIsoBox(ctx, sx, sy - 14, rx * 0.62, ry * 0.62, 18, mainColor, shadeHex(mainColor, -24), shadeHex(mainColor, -44));
    // Tech glow core
    const glow = style === 'cloning_vats' ? '#b388ff' : style === 'ore_purifier' ? '#ffd740' : style === 'service_depot' ? '#69f0ae' : '#80d8ff';
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy - 33, 6 + Math.sin(timeSec * 3.5) * 1.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'prism_tower') {
    // Sleek crystalline Prism Tower!
    drawIsoBox(ctx, sx, sy, rx * 0.85, ry * 0.85, 10, '#b0bec5', '#78909c', '#455a64');
    // Narrow spire
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.moveTo(sx - 7, sy - 8);
    ctx.lineTo(sx + 7, sy - 8);
    ctx.lineTo(sx + 4, sy - 38);
    ctx.lineTo(sx - 4, sy - 38);
    ctx.closePath();
    ctx.fill();
    // Glowing prism crystal diamond!
    const pulse = 0.75 + Math.sin(timeSec * 5 + b.id) * 0.25 + b.fireFlash * 0.5;
    ctx.save();
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 12 * pulse;
    ctx.fillStyle = '#e1f5fe';
    ctx.beginPath();
    ctx.moveTo(sx, sy - 50);
    ctx.lineTo(sx + 7, sy - 40);
    ctx.lineTo(sx, sy - 32);
    ctx.lineTo(sx - 7, sy - 40);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (style === 'tesla_coil') {
    // Iconic Soviet Tesla Coil!
    drawIsoBox(ctx, sx, sy, rx * 0.85, ry * 0.85, 9, '#616161', '#424242', '#212121');
    // Stacked copper-steel coils
    for (let ring = 0; ring < 3; ring++) {
      ctx.strokeStyle = ring === 1 ? mainColor : '#b0bec5';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(sx, sy - 15 - ring * 9, 9 - ring * 1.4, 4.5 - ring * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Electric sphere tip
    ctx.save();
    ctx.shadowColor = '#40c4ff';
    ctx.shadowBlur = 10 + b.fireFlash * 15;
    ctx.fillStyle = '#80d8ff';
    ctx.beginPath();
    ctx.arc(sx, sy - 42, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (style === 'grand_cannon') {
    // Massive French Grand Cannon!
    drawIsoBox(ctx, sx, sy, rx, ry, 14, '#78909c', '#546e7a', '#37474f');
    drawIsoBox(ctx, sx, sy - 14, rx * 0.55, ry * 0.55, 11, mainColor, shadeHex(mainColor, -25), shadeHex(mainColor, -45));
    const bx = Math.cos(b.turretAngle - Math.PI / 4) * 32;
    const by = Math.sin(b.turretAngle - Math.PI / 4) * 16 - 8;
    ctx.strokeStyle = '#eceff1';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 24);
    ctx.lineTo(sx + bx, sy - 24 + by);
    ctx.stroke();
  } else if (style === 'pillbox' || style === 'sentry_gun' || style === 'patriot' || style === 'flak_cannon') {
    drawIsoBox(ctx, sx, sy, rx * 0.85, ry * 0.85, 11, steelTop, steelLeft, steelRight);
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.arc(sx, sy - 15, 9, 0, Math.PI * 2);
    ctx.fill();
    const ang = b.turretAngle - Math.PI / 4;
    ctx.strokeStyle = '#263238';
    ctx.lineWidth = style === 'patriot' ? 4 : 2.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 16);
    ctx.lineTo(sx + Math.cos(ang) * 16, sy - 16 + Math.sin(ang) * 9 - (style === 'patriot' || style === 'flak_cannon' ? 6 : 0));
    ctx.stroke();
  } else if (style === 'nuke_silo') {
    drawIsoBox(ctx, sx, sy, rx, ry, 14, '#455a64', '#37474f', '#263238');
    // Armored missile hatch + glowing green warhead!
    ctx.fillStyle = '#102027';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 16, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffeb3b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = '#76ff03';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#76ff03';
    ctx.beginPath();
    ctx.moveTo(sx, sy - 44);
    ctx.lineTo(sx + 10, sy - 16);
    ctx.lineTo(sx - 10, sy - 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (style === 'weather_device') {
    drawIsoBox(ctx, sx, sy, rx, ry, 14, '#37474f', '#263238', '#1c262b');
    ctx.save();
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(sx, sy - 34, 24, 12, timeSec, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e0f7fa';
    ctx.beginPath();
    ctx.arc(sx, sy - 34, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (style === 'iron_curtain' || style === 'chronosphere') {
    const isIron = style === 'iron_curtain';
    drawIsoBox(ctx, sx, sy, rx, ry, 12, '#37474f', '#263238', '#1a2327');
    ctx.save();
    ctx.shadowColor = isIron ? '#ff1744' : '#448aff';
    ctx.shadowBlur = 14;
    ctx.fillStyle = isIron ? '#b71c1c' : '#2979ff';
    ctx.beginPath();
    ctx.arc(sx, sy - 30, 14 + Math.sin(timeSec * 4) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isIron ? '#ff8a80' : '#82b1ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  } else if (style === 'wall') {
    drawIsoBox(ctx, sx, sy, rx * 0.9, ry * 0.9, 10, '#cfd8dc', '#90a4ae', '#607d8b');
  } else if (style === 'tech_oil_derrick') {
    drawIsoBox(ctx, sx, sy, rx * 0.85, ry * 0.85, 8, '#4e342e', '#3e2723', '#2b1b17');
    // Derrick tower + pumping beam!
    ctx.strokeStyle = mainColor === '#9e9e9e' ? '#ffca28' : mainColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy - 8);
    ctx.lineTo(sx, sy - 40);
    ctx.lineTo(sx + 10, sy - 8);
    ctx.stroke();
    const bob = Math.sin(timeSec * 3.5 + b.id) * 5;
    ctx.strokeStyle = '#ffeb3b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(sx - 16, sy - 30 + bob);
    ctx.lineTo(sx + 16, sy - 30 - bob);
    ctx.stroke();
  } else if (style === 'civilian_building') {
    // Multi-story urban building (shows faction garrison windows!)
    drawIsoBox(ctx, sx, sy, rx * 0.9, ry * 0.9, 34, '#d7ccc8', '#a1887f', '#795548');
    // Windows
    const garColor = b.garrisonedIds.length > 0 ? houseColor : '#263238';
    for (let floor = 0; floor < 3; floor++) {
      for (let w = -1; w <= 1; w++) {
        ctx.fillStyle = garColor;
        ctx.fillRect(sx - rx * 0.55 + (w + 1) * 9, sy - 8 - floor * 9, 5, 5);
        ctx.fillRect(sx + rx * 0.1 + (w + 1) * 9, sy - 8 - floor * 9, 5, 5);
      }
    }
    if (b.garrisonedIds.length > 0) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`🛡${b.garrisonedIds.length}`, sx, sy - 42);
    }
  } else if (style === 'ore_drill') {
    drawIsoBox(ctx, sx, sy, 14, 7, 16, '#ffb300', '#e65100', '#bf360c');
    ctx.fillStyle = '#fff59d';
    ctx.beginPath();
    ctx.arc(sx, sy - 18, 4 + Math.sin(timeSec * 5) * 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawIsoBox(ctx, sx, sy, rx, ry, 18, mainColor, shadeHex(mainColor, -24), shadeHex(mainColor, -45));
  }

  // Damage fire & rising smoke if HP < 55%!
  const hpRatio = b.hp / b.maxHp;
  if (hpRatio < 0.55 && def.techType !== 'ore_drill') {
    const puff = (timeSec * 2 + b.id) % 1;
    ctx.fillStyle = `rgba(30,30,30,${0.65 * (1 - puff)})`;
    ctx.beginPath();
    ctx.arc(sx + Math.sin(timeSec * 3) * 4, sy - 24 - puff * 26, 7 + puff * 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,${Math.round(100 + Math.sin(timeSec * 16) * 60)},0,0.85)`;
    ctx.beginPath();
    ctx.arc(sx + 3, sy - 18, 5 + Math.sin(timeSec * 14) * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Repair wrench icon pulsing when repairing
  if (b.repairing) {
    ctx.fillStyle = '#69f0ae';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔧', sx, sy - 46 + Math.sin(timeSec * 6) * 3);
  }

  // Crazy Ivan ticking bomb!
  if (b.ivanBombTimer > 0) {
    ctx.fillStyle = '#ff3d00';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`💣 ${b.ivanBombTimer.toFixed(1)}s`, sx, sy - 50);
  }

  // Health Bar (shown when selected or damaged)
  if ((selected || hpRatio < 0.99) && def.techType !== 'ore_drill') {
    drawHealthBar(ctx, sx, sy - 46, Math.max(36, rx * 1.1), hpRatio, b.veterancy);
  }

  ctx.restore();
}

export function drawUnit(
  ctx: CanvasRenderingContext2D,
  u: UnitEntity,
  sx: number,
  sy: number,
  houseColor: string,
  timeSec: number,
  selected: boolean,
  isViewerAlly: boolean,
  theme: 'snow' | 'temperate' | 'desert' | 'urban' | 'island'
): void {
  const def = UNITS[u.defId];
  if (!def) return;

  // Mirage Tank tree camouflage!!
  if (u.disguisedAs === 'tree') {
    drawTree(ctx, sx, sy, theme, timeSec, u.id, isViewerAlly ? 0.82 : 1.0);
    if (isViewerAlly) {
      ctx.strokeStyle = selected ? '#76ff03' : houseColor;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.ellipse(sx, sy, 14, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    return;
  }

  // Typhoon Submarine submerged translucency!
  const submerged = def.abilities.includes('submerged') && u.fireFlash <= 0;
  if (submerged && !isViewerAlly) return;

  const altPx = u.isAirborne ? (def.id === 'kirov' ? 54 : 38) + Math.sin(timeSec * 3.2 + u.id) * 3.5 : 0;
  const drawY = sy - altPx;
  const iron = u.ironCurtainTimer > 0;
  const bodyColor = iron ? '#5c0000' : houseColor;

  ctx.save();
  if (submerged) ctx.globalAlpha = 0.55;

  // Selection ring on ground
  if (selected) {
    ctx.strokeStyle = '#76ff03';
    ctx.lineWidth = 2;
    const rad = Math.max(12, def.radius * 28);
    ctx.beginPath();
    ctx.ellipse(sx, sy, rad, rad * 0.52, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ground shadow
  ctx.fillStyle = u.isAirborne ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.34)';
  const shadR = Math.max(7, def.radius * 22);
  ctx.beginPath();
  ctx.ellipse(sx + (u.isAirborne ? 10 : 3), sy + (u.isAirborne ? 6 : 2), shadR, shadR * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Isometric screen-space facing angle
  const isoAngle = Math.atan2(
    Math.sin(u.angle) + Math.cos(u.angle),
    Math.cos(u.angle) - Math.sin(u.angle)
  );
  const isoTurret = Math.atan2(
    Math.sin(u.turretAngle) + Math.cos(u.turretAngle),
    Math.cos(u.turretAngle) - Math.sin(u.turretAngle)
  );

  // ========================================================
  // CATEGORY RENDERING
  // ========================================================
  if (def.category === 'infantry') {
    // Deployed sandbag fortification for PLA Soldier & GI!!
    if (u.deployed && def.abilities.includes('deploy_sandbag')) {
      ctx.fillStyle = '#c8a96e';
      ctx.strokeStyle = '#6d4c41';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(sx, drawY + 1, 12, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (u.deployed && def.abilities.includes('deploy_rad')) {
      ctx.strokeStyle = 'rgba(118,255,3,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(sx, drawY, 15 + Math.sin(timeSec * 8) * 3, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (def.id === 'dog') {
      ctx.fillStyle = '#795548';
      ctx.beginPath();
      ctx.ellipse(sx, drawY - 4, 6.5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bodyColor;
      ctx.fillRect(sx - 2, drawY - 6, 4, 3);
    } else {
      // Crisp soldier figure
      const bob = Math.hypot(u.vx, u.vy) > 0.2 ? Math.sin(timeSec * 14 + u.id) * 1.6 : 0;
      // Legs
      ctx.fillStyle = '#263238';
      ctx.fillRect(sx - 3, drawY - 5, 2.5, 5);
      ctx.fillRect(sx + 0.5, drawY - 5, 2.5, 5);
      // Torso in faction color
      ctx.fillStyle = def.id === 'desolator' ? '#76ff03' : def.id === 'engineer' || def.id === 'china_engineer' ? '#ffca28' : bodyColor;
      ctx.fillRect(sx - 4, drawY - 12 + bob, 8, 7.5);
      // Helmet / head
      ctx.fillStyle = def.id === 'yuri' ? '#ab47bc' : def.id === 'tanya' ? '#ff80ab' : def.id === 'tesla_trooper' ? '#40c4ff' : '#ffe0b2';
      ctx.beginPath();
      ctx.arc(sx, drawY - 14.5 + bob, 3.6, 0, Math.PI * 2);
      ctx.fill();
      // Weapon barrel
      ctx.strokeStyle = '#eceff1';
      ctx.lineWidth = def.id === 'sniper' || u.deployed ? 2.4 : 1.7;
      ctx.beginPath();
      ctx.moveTo(sx, drawY - 9 + bob);
      ctx.lineTo(sx + Math.cos(isoTurret) * (def.id === 'sniper' ? 13 : 9), drawY - 9 + bob + Math.sin(isoTurret) * 6);
      ctx.stroke();
    }
  } else if (def.id === 'kirov') {
    // ICONIC KIROV AIRSHIP!!
    ctx.save();
    ctx.translate(sx, drawY);
    // Giant red zeppelin hull
    const grad = ctx.createLinearGradient(0, -18, 0, 16);
    grad.addColorStop(0, shadeHex(bodyColor, 35));
    grad.addColorStop(0.5, bodyColor);
    grad.addColorStop(1, '#3b0000');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Shark mouth decal!
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(15, 2);
    ctx.lineTo(27, 4);
    ctx.lineTo(21, 9);
    ctx.closePath();
    ctx.fill();
    // Tail fins
    ctx.fillStyle = '#ffca28';
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-36, -12);
    ctx.lineTo(-22, -6);
    ctx.closePath();
    ctx.fill();
    // Gondola underbelly
    ctx.fillStyle = '#37474f';
    ctx.fillRect(-10, 13, 20, 6);
    ctx.restore();
  } else if (def.isAircraft) {
    // Black Eagle / Harrier / Rocketeer
    if (def.id === 'rocketeer') {
      // Hovering Jetpack Soldier
      ctx.fillStyle = bodyColor;
      ctx.fillRect(sx - 4, drawY - 10, 8, 8);
      ctx.fillStyle = '#e0f7fa';
      ctx.beginPath();
      ctx.arc(sx, drawY - 13, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Thruster flame
      ctx.fillStyle = '#ffab00';
      ctx.beginPath();
      ctx.moveTo(sx - 3, drawY - 2);
      ctx.lineTo(sx, drawY + 7 + Math.sin(timeSec * 30) * 3);
      ctx.lineTo(sx + 3, drawY - 2);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(sx, drawY);
      ctx.rotate(isoAngle);
      const isBlackEagle = def.id === 'black_eagle';
      ctx.fillStyle = isBlackEagle ? '#263238' : '#b0bec5';
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 1.8;
      // Forward-swept wings for Black Eagle!
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(2, -16);
      ctx.lineTo(-6, -13);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-6, 13);
      ctx.lineTo(2, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Cockpit
      ctx.fillStyle = '#40c4ff';
      ctx.beginPath();
      ctx.ellipse(6, 0, 5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Afterburner
      ctx.fillStyle = '#ff6d00';
      ctx.beginPath();
      ctx.arc(-16, 0, 3 + Math.sin(timeSec * 40) * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (def.isNaval) {
    // Naval water wake!
    ctx.strokeStyle = 'rgba(225,245,254,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(sx, drawY + 3, def.radius * 30, def.radius * 14, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(sx, drawY);
    if (def.id === 'dolphin' || def.id === 'giant_squid') {
      ctx.fillStyle = def.id === 'dolphin' ? '#80deea' : '#ad1457';
      ctx.beginPath();
      ctx.ellipse(0, -3, 13, 6, isoAngle * 0.25, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const len = def.id === 'carrier' || def.id === 'dreadnought' ? 30 : 21;
      const wid = def.id === 'carrier' || def.id === 'dreadnought' ? 12 : 9;
      ctx.rotate(isoAngle * 0.45);
      // Hull
      ctx.fillStyle = '#455a64';
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.lineTo(len * 0.55, -wid);
      ctx.lineTo(-len * 0.85, -wid * 0.85);
      ctx.lineTo(-len, 0);
      ctx.lineTo(-len * 0.85, wid * 0.85);
      ctx.lineTo(len * 0.55, wid);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Carrier flight deck stripes or Dreadnought twin missile silos
      if (def.id === 'carrier') {
        ctx.strokeStyle = '#ffeb3b';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(-22, 0);
        ctx.lineTo(22, 0);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (def.id === 'dreadnought') {
        ctx.fillStyle = '#ff5252';
        ctx.fillRect(-14, -6, 12, 4);
        ctx.fillRect(-14, 2, 12, 4);
      } else {
        ctx.fillStyle = bodyColor;
        ctx.fillRect(-6, -4, 12, 8);
      }
    }
    ctx.restore();
  } else {
    // LAND & AMPHIBIOUS VEHICLES (Tanks, Apocalypse, Prism, V3, Miners, MCV, IFV, Terror Drone!)
    if (def.id === 'terror_drone') {
      ctx.strokeStyle = '#b0bec5';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + timeSec * 4;
        ctx.beginPath();
        ctx.moveTo(sx, drawY - 4);
        ctx.lineTo(sx + Math.cos(a) * 10, drawY - 2 + Math.sin(a) * 5);
        ctx.stroke();
      }
      ctx.fillStyle = '#212121';
      ctx.beginPath();
      ctx.arc(sx, drawY - 5, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff1744';
      ctx.beginPath();
      ctx.arc(sx + 1, drawY - 5, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const isApoc = def.id === 'apocalypse';
      const isMcv = def.abilities.includes('deploy_mcv');
      const isMiner = def.abilities.includes('harvester');
      const w = isApoc || isMcv ? 18 : isMiner ? 16 : 13;
      const h = isApoc || isMcv ? 11 : 8.5;

      // Armored Tracks + Hull
      drawIsoBox(ctx, sx, drawY, w, h, isMcv ? 12 : isApoc ? 10 : 7, bodyColor, shadeHex(bodyColor, -26), shadeHex(bodyColor, -48));

      // Special superstructure
      if (def.id === 'prism_tank') {
        ctx.save();
        ctx.shadowColor = '#00e5ff';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#e1f5fe';
        ctx.beginPath();
        ctx.arc(sx, drawY - 12, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (def.id === 'v3_launcher') {
        // Giant angled V3 missile on truck bed!
        ctx.strokeStyle = '#eceff1';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(sx - 8, drawY - 6);
        ctx.lineTo(sx + 10, drawY - 21);
        ctx.stroke();
        ctx.fillStyle = '#ff1744';
        ctx.beginPath();
        ctx.arc(sx + 11, drawY - 22, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (def.id === 'demo_truck') {
        ctx.fillStyle = '#76ff03';
        ctx.beginPath();
        ctx.arc(sx, drawY - 12, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (isMiner) {
        // Cargo bin filled visually with Gold or Purple Gems!
        const fillRatio = (u.cargoOre + u.cargoGems) / (def.harvestCapacity ?? 30);
        ctx.fillStyle = '#263238';
        ctx.fillRect(sx - 8, drawY - 13, 16, 6);
        if (fillRatio > 0.05) {
          ctx.fillStyle = u.cargoGems > u.cargoOre ? '#e040fb' : '#ffd54f';
          ctx.fillRect(sx - 7, drawY - 12, Math.round(14 * Math.min(1, fillRatio)), 4);
        }
      } else if (!isMcv) {
        // Rotating Tank Turret + Barrel(s)!
        drawIsoBox(ctx, sx, drawY - 7, w * 0.55, h * 0.55, 6, shadeHex(bodyColor, 18), bodyColor, shadeHex(bodyColor, -35));
        const bLen = isApoc ? 19 : def.id === 'tank_destroyer' ? 20 : 15;
        const bx = Math.cos(isoTurret) * bLen;
        const by = Math.sin(isoTurret) * bLen * 0.55;
        ctx.strokeStyle = '#cfd8dc';
        ctx.lineWidth = isApoc ? 2.6 : 2.8;
        if (isApoc) {
          // Twin heavy Apocalypse barrels!
          const px = -Math.sin(isoTurret) * 2.8;
          const py = Math.cos(isoTurret) * 1.8;
          ctx.beginPath();
          ctx.moveTo(sx + px, drawY - 12 + py);
          ctx.lineTo(sx + px + bx, drawY - 12 + py + by);
          ctx.moveTo(sx - px, drawY - 12 - py);
          ctx.lineTo(sx - px + bx, drawY - 12 - py + by);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(sx, drawY - 11);
          ctx.lineTo(sx + bx, drawY - 11 + by);
          ctx.stroke();
        }
      }

      // Muzzle flash!
      if (u.fireFlash > 0.3) {
        const fx = sx + Math.cos(isoTurret) * 18;
        const fy = drawY - 11 + Math.sin(isoTurret) * 10;
        ctx.fillStyle = '#fff59d';
        ctx.beginPath();
        ctx.arc(fx, fy, 5 * u.fireFlash, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Iron Curtain crimson pulsing aura!
  if (iron) {
    ctx.strokeStyle = `rgba(255,23,68,${0.6 + Math.sin(timeSec * 12) * 0.4})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(sx, drawY - 4, 18, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Terror Drone / Crazy Ivan warning icons
  if (u.terrorDroneInside) {
    ctx.fillStyle = '#ff5252';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🕷', sx, drawY - 22);
  }
  if (u.ivanBombTimer > 0) {
    ctx.fillStyle = '#ff9100';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`💣${u.ivanBombTimer.toFixed(1)}`, sx, drawY - 24);
  }

  // Transport passenger badge
  if (u.passengers.length > 0) {
    ctx.fillStyle = '#80d8ff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`👥${u.passengers.length}`, sx, drawY - 24);
  }

  // Health Bar & Veterancy Chevrons
  const hpRatio = u.hp / u.maxHp;
  if (selected || hpRatio < 0.99 || u.veterancy > 0) {
    drawHealthBar(ctx, sx, drawY - (def.category === 'infantry' ? 22 : def.id === 'kirov' ? 24 : 22), Math.max(20, def.radius * 42), hpRatio, u.veterancy);
  }

  ctx.restore();
}

export function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  ratio: number,
  veterancy: 0 | 1 | 2
): void {
  const r = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(cx - w / 2 - 1, y - 1, w + 2, 5);
  ctx.fillStyle = r > 0.55 ? '#69f0ae' : r > 0.25 ? '#ffca28' : '#ff1744';
  ctx.fillRect(cx - w / 2, y, w * r, 3);

  // Veterancy badge (Veteran ★ / Elite ★★★!)
  if (veterancy > 0) {
    ctx.fillStyle = veterancy === 2 ? '#ff1744' : '#ffd700';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(veterancy === 2 ? '★★★' : '★', cx, y - 3);
  }
}

export function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (num & 255) + amount));
  return `rgb(${r},${g},${b})`;
}
