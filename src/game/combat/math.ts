import type { Vec2 } from "../types";

export function calculateDamage(baseDamage: number, attackBonus = 0, defense = 0): number {
  return Math.max(1, Math.round(baseDamage + attackBonus - defense));
}

export function comboDamage(comboIndex: number, bladeBlessing: boolean): number {
  const values = [16, 18, 24] as const;
  const safeIndex = Math.max(0, Math.min(values.length - 1, Math.floor(comboIndex)));
  return calculateDamage(values[safeIndex] ?? values[0], bladeBlessing ? 3 : 0);
}

export function distanceSquared(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function normalized(vector: Vec2, fallback: Vec2 = { x: 1, y: 0 }): Vec2 {
  const length = Math.hypot(vector.x, vector.y);
  if (length < 0.0001) return fallback;
  return { x: vector.x / length, y: vector.y / length };
}

export function withinCone(
  origin: Vec2,
  facing: Vec2,
  target: Vec2,
  range: number,
  arcDegrees: number,
): boolean {
  const toTarget = { x: target.x - origin.x, y: target.y - origin.y };
  const distance = Math.hypot(toTarget.x, toTarget.y);
  if (distance > range || distance < 0.0001) return false;
  const direction = normalized(toTarget);
  const forward = normalized(facing);
  const dot = Math.max(-1, Math.min(1, direction.x * forward.x + direction.y * forward.y));
  const angle = Math.acos(dot) * (180 / Math.PI);
  return angle <= arcDegrees / 2;
}

export function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
