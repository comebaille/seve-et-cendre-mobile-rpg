import { describe, expect, it } from "vitest";
import { WORLD_TILE_SIZE } from "../src/game/data/balance";
import { buildLevelBlueprint } from "../src/game/world/levelBlueprint";

describe("level blueprint", () => {
  it("keeps all critical anchors on walkable tiles", () => {
    const level = buildLevelBlueprint();
    const anchors = [level.playerSpawn, level.npc, level.altar, level.bossSpawn, level.portal];
    anchors.forEach((anchor) => expect(level.isWalkableWorld(anchor.x, anchor.y)).toBe(true));
  });

  it("blocks sight through the room wall but not within a room", () => {
    const level = buildLevelBlueprint();
    expect(level.hasLineOfSight(6 * WORLD_TILE_SIZE, 15 * WORLD_TILE_SIZE, 9 * WORLD_TILE_SIZE, 15 * WORLD_TILE_SIZE)).toBe(true);
    expect(level.hasLineOfSight(6 * WORLD_TILE_SIZE, 15 * WORLD_TILE_SIZE, 22 * WORLD_TILE_SIZE, 7 * WORLD_TILE_SIZE)).toBe(false);
  });
});
