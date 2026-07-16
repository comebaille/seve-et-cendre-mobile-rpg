import { WORLD_TILE_SIZE } from "../data/balance";
import type { DecorDefinition, EncounterDefinition } from "../types";

export const LEVEL_WIDTH = 58;
export const LEVEL_HEIGHT = 32;

type Grid = number[][];
type Rect = Readonly<{ x: number; y: number; width: number; height: number }>;

const rooms: Rect[] = [
  { x: 2, y: 11, width: 11, height: 9 },
  { x: 5, y: 22, width: 12, height: 8 },
  { x: 16, y: 2, width: 13, height: 10 },
  { x: 17, y: 14, width: 14, height: 11 },
  { x: 31, y: 15, width: 7, height: 7 },
  { x: 39, y: 6, width: 17, height: 19 },
];

const corridors: Rect[] = [
  { x: 12, y: 14, width: 6, height: 3 },
  { x: 7, y: 19, width: 3, height: 4 },
  { x: 21, y: 11, width: 3, height: 4 },
  { x: 30, y: 17, width: 10, height: 3 },
];

function makeGrid(fill: number): Grid {
  return Array.from({ length: LEVEL_HEIGHT }, () => Array<number>(LEVEL_WIDTH).fill(fill));
}

function carve(grid: Grid, rect: Rect): void {
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const row = grid[y];
      if (row && x >= 0 && x < LEVEL_WIDTH) row[x] = 1;
    }
  }
}

function isFloor(grid: Grid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < LEVEL_WIDTH && y < LEVEL_HEIGHT && grid[y]?.[x] === 1;
}

function floorFrame(x: number, y: number): number {
  const hash = Math.abs((x * 73856093) ^ (y * 19349663));
  if (hash % 17 === 0) return 51;
  if (hash % 11 === 0) return 49;
  if (hash % 7 === 0) return 50;
  return 48;
}

function wallFrame(x: number, y: number): number {
  const hash = Math.abs((x * 31) ^ (y * 17));
  return hash % 6 === 0 ? 37 : hash % 9 === 0 ? 38 : 1;
}

export interface LevelBlueprint {
  walkable: Grid;
  floorLayer: Grid;
  wallLayer: Grid;
  playerSpawn: { x: number; y: number };
  sanctuarySpawn: { x: number; y: number };
  npc: { x: number; y: number };
  altar: { x: number; y: number };
  gate: { x: number; y: number };
  bossSpawn: { x: number; y: number };
  portal: { x: number; y: number };
  encounters: EncounterDefinition[];
  decor: DecorDefinition[];
  isWalkableWorld: (x: number, y: number) => boolean;
  hasLineOfSight: (fromX: number, fromY: number, toX: number, toY: number) => boolean;
}

function world(tileX: number, tileY: number): { x: number; y: number } {
  return {
    x: tileX * WORLD_TILE_SIZE + WORLD_TILE_SIZE / 2,
    y: tileY * WORLD_TILE_SIZE + WORLD_TILE_SIZE / 2,
  };
}

export function buildLevelBlueprint(): LevelBlueprint {
  const walkable = makeGrid(0);
  rooms.forEach((room) => carve(walkable, room));
  corridors.forEach((corridor) => carve(walkable, corridor));

  const floorLayer = makeGrid(-1);
  const wallLayer = makeGrid(-1);

  for (let y = 0; y < LEVEL_HEIGHT; y += 1) {
    for (let x = 0; x < LEVEL_WIDTH; x += 1) {
      if (isFloor(walkable, x, y)) {
        const row = floorLayer[y];
        if (row) row[x] = floorFrame(x, y);
        continue;
      }
      const touchesFloor =
        isFloor(walkable, x - 1, y) ||
        isFloor(walkable, x + 1, y) ||
        isFloor(walkable, x, y - 1) ||
        isFloor(walkable, x, y + 1) ||
        isFloor(walkable, x - 1, y - 1) ||
        isFloor(walkable, x + 1, y - 1) ||
        isFloor(walkable, x - 1, y + 1) ||
        isFloor(walkable, x + 1, y + 1);
      if (touchesFloor) {
        const row = wallLayer[y];
        if (row) row[x] = wallFrame(x, y);
      }
    }
  }

  const isWalkableWorld = (x: number, y: number): boolean => {
    const tileX = Math.floor(x / WORLD_TILE_SIZE);
    const tileY = Math.floor(y / WORLD_TILE_SIZE);
    return isFloor(walkable, tileX, tileY);
  };

  const hasLineOfSight = (fromX: number, fromY: number, toX: number, toY: number): boolean => {
    const distance = Math.hypot(toX - fromX, toY - fromY);
    const steps = Math.max(1, Math.ceil(distance / (WORLD_TILE_SIZE * 0.45)));
    for (let index = 1; index < steps; index += 1) {
      const t = index / steps;
      if (!isWalkableWorld(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t)) return false;
    }
    return true;
  };

  return {
    walkable,
    floorLayer,
    wallLayer,
    playerSpawn: world(6, 17),
    sanctuarySpawn: world(34, 18),
    npc: world(6, 14),
    altar: world(27, 19),
    gate: world(38, 18),
    bossSpawn: world(48, 15),
    portal: world(53, 15),
    encounters: [
      {
        id: "north-heart",
        sigil: "ember",
        label: "Braise de Cendre",
        ...world(22, 7),
        enemies: [
          { kind: "thornling", ...world(19, 7) },
          { kind: "thornling", ...world(25, 8) },
          { kind: "wisp", ...world(22, 5) },
        ],
      },
      {
        id: "south-heart",
        sigil: "root",
        label: "Braise de Racine",
        ...world(11, 26),
        enemies: [
          { kind: "thornling", ...world(8, 25) },
          { kind: "ram", ...world(13, 27) },
        ],
      },
      {
        id: "center-heart",
        sigil: "sap",
        label: "Braise de Sève",
        ...world(23, 19),
        enemies: [
          { kind: "thornling", ...world(20, 17) },
          { kind: "wisp", ...world(26, 17) },
          { kind: "ram", ...world(23, 22) },
        ],
      },
    ],
    decor: [
      { frame: 57, ...world(4, 13) },
      { frame: 58, ...world(9, 13) },
      { frame: 61, ...world(4, 18) },
      { frame: 62, ...world(10, 18) },
      { frame: 125, ...world(3, 12), scale: 2 },
      { frame: 125, ...world(11, 12), scale: 2 },
      { frame: 126, ...world(17, 3), scale: 2 },
      { frame: 126, ...world(27, 3), scale: 2 },
      { frame: 59, ...world(18, 10) },
      { frame: 60, ...world(27, 10) },
      { frame: 55, ...world(6, 23) },
      { frame: 56, ...world(15, 28) },
      { frame: 64, ...world(18, 24) },
      { frame: 65, ...world(29, 24) },
      { frame: 19, ...world(32, 16), scale: 2 },
      { frame: 19, ...world(36, 20), scale: 2 },
      { frame: 73, ...world(42, 8) },
      { frame: 74, ...world(53, 8) },
      { frame: 79, ...world(42, 23) },
      { frame: 80, ...world(53, 23) },
    ],
    isWalkableWorld,
    hasLineOfSight,
  };
}
