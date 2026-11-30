import type { ArmorType, WarheadType } from './types';

// Isometric tile geometry (HD crisp 2:1 isometric diamond)
export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_TILE_W = TILE_W / 2;
export const HALF_TILE_H = TILE_H / 2;

export const SIM_TPS = 20; // 20 ticks/sec authoritative simulation
export const SIM_DT = 1 / SIM_TPS;

// Classic 8 Red Alert 2 House Colors
export const FACTION_COLORS = [
  { name: '鲜红', hex: '#e53935', light: '#ff6f60', dark: '#9a0007' },
  { name: '海蓝', hex: '#1e88e5', light: '#6ab7ff', dark: '#005cb2' },
  { name: '金黄', hex: '#fdd835', light: '#ffff6b', dark: '#c6a700' },
  { name: '翠绿', hex: '#43a047', light: '#76d275', dark: '#00701a' },
  { name: '天青', hex: '#00acc1', light: '#5ddef4', dark: '#007c91' },
  { name: '紫罗兰', hex: '#8e24aa', light: '#c158dc', dark: '#5c007a' },
  { name: '炽橙', hex: '#fb8c00', light: '#ffbd45', dark: '#c25e00' },
  { name: '玫粉', hex: '#d81b60', light: '#ff5c8d', dark: '#a00037' },
] as const;

// Authentic RA2 Warhead vs Armor damage multiplier matrix
export const DAMAGE_MATRIX: Record<WarheadType, Record<ArmorType, number>> = {
  sa: {
    none: 1.0,
    flak: 0.75,
    light: 0.4,
    medium: 0.25,
    heavy: 0.15,
    wood: 0.35,
    steel: 0.2,
    concrete: 0.1,
  },
  he: {
    none: 0.9,
    flak: 0.85,
    light: 0.75,
    medium: 0.65,
    heavy: 0.55,
    wood: 1.1,
    steel: 0.9,
    concrete: 0.75,
  },
  ap: {
    none: 0.35,
    flak: 0.5,
    light: 0.95,
    medium: 1.05,
    heavy: 1.0,
    wood: 0.7,
    steel: 0.8,
    concrete: 0.6,
  },
  prism: {
    none: 1.2,
    flak: 1.0,
    light: 1.0,
    medium: 0.95,
    heavy: 0.85,
    wood: 1.25,
    steel: 1.15,
    concrete: 1.0,
  },
  tesla: {
    none: 1.35,
    flak: 1.1,
    light: 1.15,
    medium: 1.1,
    heavy: 0.95,
    wood: 0.9,
    steel: 0.95,
    concrete: 0.75,
  },
  aa: {
    none: 0.6,
    flak: 0.5,
    light: 1.1,
    medium: 0.5,
    heavy: 0.7,
    wood: 0.3,
    steel: 0.25,
    concrete: 0.15,
  },
  c4: {
    none: 1.0,
    flak: 1.0,
    light: 1.0,
    medium: 1.0,
    heavy: 1.0,
    wood: 5.0,
    steel: 5.0,
    concrete: 5.0,
  },
  nuke: {
    none: 2.0,
    flak: 1.8,
    light: 1.5,
    medium: 1.3,
    heavy: 1.15,
    wood: 1.6,
    steel: 1.4,
    concrete: 1.15,
  },
  rad: {
    none: 1.8,
    flak: 1.4,
    light: 0.9,
    medium: 0.6,
    heavy: 0.35,
    wood: 0.1,
    steel: 0.05,
    concrete: 0.02,
  },
  chrono: {
    none: 1.2,
    flak: 1.1,
    light: 1.0,
    medium: 0.9,
    heavy: 0.8,
    wood: 0.7,
    steel: 0.6,
    concrete: 0.5,
  },
  sonic: {
    none: 0.8,
    flak: 0.7,
    light: 1.1,
    medium: 1.1,
    heavy: 1.05,
    wood: 0.9,
    steel: 0.8,
    concrete: 0.5,
  },
  dog: {
    none: 4.0,
    flak: 2.5,
    light: 0.0,
    medium: 0.0,
    heavy: 0.0,
    wood: 0.0,
    steel: 0.0,
    concrete: 0.0,
  },
  sniper: {
    none: 4.0,
    flak: 3.0,
    light: 0.05,
    medium: 0.0,
    heavy: 0.0,
    wood: 0.0,
    steel: 0.0,
    concrete: 0.0,
  },
  repair: {
    none: 0,
    flak: 0,
    light: -1,
    medium: -1,
    heavy: -1,
    wood: -1,
    steel: -1,
    concrete: -1,
  },
};

export const VETERANCY_BONUSES = {
  0: { damage: 1.0, fireRate: 1.0, speed: 1.0, armor: 1.0, selfHeal: 0 },
  1: { damage: 1.25, fireRate: 1.18, speed: 1.12, armor: 0.85, selfHeal: 2 },
  2: { damage: 1.65, fireRate: 1.5, speed: 1.25, armor: 0.7, selfHeal: 12 }, // 3-Star Elite!
} as const;

export const BUILD_RADIUS_TILES = 8;
export const ORE_VALUE_PER_UNIT = 25;
export const GEM_VALUE_PER_UNIT = 55;
export const SELL_REFUND_RATIO = 0.5;
export const REPAIR_COST_PER_HP = 0.25;
