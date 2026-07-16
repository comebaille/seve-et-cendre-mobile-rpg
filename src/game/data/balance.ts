import type { EnemyKind } from "../types";

export const GAME_WIDTH = 480;
export const GAME_HEIGHT = 270;
export const SOURCE_TILE_SIZE = 16;
export const WORLD_SCALE = 2;
export const WORLD_TILE_SIZE = SOURCE_TILE_SIZE * WORLD_SCALE;

export const PLAYER_BALANCE = {
  maxHp: 100,
  speed: 82,
  attackRange: 30,
  attackArcDeg: 105,
  comboDamage: [16, 18, 24] as const,
  comboWindowMs: 550,
  attackCooldownMs: 280,
  dashSpeed: 267,
  dashDurationMs: 180,
  dashCooldownMs: 1150,
  dashInvulnerabilityMs: 160,
  hurtInvulnerabilityMs: 650,
  aimAssistRange: 56,
  aimAssistArcDeg: 36,
} as const;

export interface EnemySpec {
  frame: number;
  hp: number;
  speed: number;
  perception: number;
  preferredDistance: number;
  attackRange: number;
  damage: number;
  windupMs: number;
  activeMs: number;
  recoveryMs: number;
  cooldownMs: number;
  essence: number;
  scale: number;
}

export const ENEMY_SPECS: Record<EnemyKind, EnemySpec> = {
  thornling: {
    frame: 108,
    hp: 52,
    speed: 48,
    perception: 132,
    preferredDistance: 22,
    attackRange: 28,
    damage: 12,
    windupMs: 420,
    activeMs: 90,
    recoveryMs: 780,
    cooldownMs: 1200,
    essence: 12,
    scale: 2,
  },
  wisp: {
    frame: 110,
    hp: 38,
    speed: 34,
    perception: 148,
    preferredDistance: 104,
    attackRange: 132,
    damage: 10,
    windupMs: 650,
    activeMs: 80,
    recoveryMs: 1000,
    cooldownMs: 1750,
    essence: 15,
    scale: 2,
  },
  ram: {
    frame: 122,
    hp: 84,
    speed: 38,
    perception: 142,
    preferredDistance: 74,
    attackRange: 96,
    damage: 18,
    windupMs: 780,
    activeMs: 320,
    recoveryMs: 1250,
    cooldownMs: 2500,
    essence: 22,
    scale: 2.25,
  },
};

export const BOSS_BALANCE = {
  frame: 87,
  hp: 420,
  speed: 44,
  perception: 220,
  sweepDamage: 16,
  chargeDamage: 22,
  rootDamage: 12,
  sweepWindupMs: 650,
  chargeWindupMs: 850,
  rootWindupMs: 900,
  phaseTwoRatio: 0.5,
} as const;
