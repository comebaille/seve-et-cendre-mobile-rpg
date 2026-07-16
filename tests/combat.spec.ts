import { describe, expect, it } from "vitest";
import { calculateDamage, comboDamage, normalized, withinCone } from "../src/game/combat/math";

describe("combat math", () => {
  it("keeps at least one damage after defense", () => {
    expect(calculateDamage(4, 0, 99)).toBe(1);
  });

  it("applies the blade blessing to every combo hit", () => {
    expect([0, 1, 2].map((index) => comboDamage(index, true))).toEqual([19, 21, 27]);
  });

  it("normalizes movement without producing NaN on zero input", () => {
    expect(normalized({ x: 0, y: 0 }, { x: 0, y: -1 })).toEqual({ x: 0, y: -1 });
    expect(normalized({ x: 3, y: 4 })).toEqual({ x: 0.6, y: 0.8 });
  });

  it("accepts targets in range and inside the attack arc only", () => {
    const origin = { x: 10, y: 10 };
    const facing = { x: 1, y: 0 };
    expect(withinCone(origin, facing, { x: 35, y: 12 }, 30, 105)).toBe(true);
    expect(withinCone(origin, facing, { x: -5, y: 10 }, 30, 105)).toBe(false);
    expect(withinCone(origin, facing, { x: 50, y: 10 }, 30, 105)).toBe(false);
  });
});
