export type Vec2 = Readonly<{ x: number; y: number }>;

export type EnemyKind = "thornling" | "wisp" | "ram";
export type EnemyState = "idle" | "chase" | "windup" | "attack" | "recover" | "stagger" | "dead";

export type EncounterId = "north-heart" | "south-heart" | "center-heart";
export type SigilId = "ember" | "root" | "sap";

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  y: number;
}

export interface EncounterDefinition {
  id: EncounterId;
  sigil: SigilId;
  label: string;
  x: number;
  y: number;
  enemies: EnemySpawn[];
}

export interface DecorDefinition {
  frame: number;
  x: number;
  y: number;
  scale?: number;
  depth?: number;
}

export interface PlayerSnapshot {
  hp: number;
  maxHp: number;
  dashRatio: number;
  sigils: number;
  essence: number;
  questTitle: string;
  questDetail: string;
}

export interface SessionStats {
  defeatedEnemies: number;
  damageTaken: number;
  deaths: number;
  startedAt: number;
}
