export const SAVE_SCHEMA_VERSION = 1 as const;

export type Checkpoint = "entrance" | "sanctum";
export type QuestStage = "intro" | "embers" | "blessing" | "boss" | "complete";
export type Blessing = "heart" | "blade" | "wind" | null;
export type Handedness = "left" | "right";

export interface SaveData {
  version: typeof SAVE_SCHEMA_VERSION;
  checkpoint: Checkpoint;
  questStage: QuestStage;
  sigils: string[];
  blessing: Blessing;
  essence: number;
  defeatedEncounters: string[];
  bossDefeated: boolean;
  playTimeSeconds: number;
}

export interface Settings {
  vibrations: boolean;
  reducedMotion: boolean;
  handedness: Handedness;
}

export type SettingsPatch = Partial<Settings>;

export const DEFAULT_SAVE: Readonly<SaveData> = Object.freeze({
  version: SAVE_SCHEMA_VERSION,
  checkpoint: "entrance",
  questStage: "intro",
  sigils: [],
  blessing: null,
  essence: 0,
  defeatedEncounters: [],
  bossDefeated: false,
  playTimeSeconds: 0,
});

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  vibrations: true,
  reducedMotion: false,
  handedness: "right",
});

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string" && entry.length > 0);

const containsUniqueValues = (values: readonly string[]): boolean =>
  new Set(values).size === values.length;

const isCheckpoint = (value: unknown): value is Checkpoint =>
  value === "entrance" || value === "sanctum";

const isQuestStage = (value: unknown): value is QuestStage =>
  value === "intro" ||
  value === "embers" ||
  value === "blessing" ||
  value === "boss" ||
  value === "complete";

const isBlessing = (value: unknown): value is Blessing =>
  value === null || value === "heart" || value === "blade" || value === "wind";

/** Dependency-free runtime validation: localStorage content is always untrusted. */
export const isSaveData = (value: unknown): value is SaveData => {
  if (!isRecord(value)) {
    return false;
  }

  if (!isStringArray(value.sigils) || !isStringArray(value.defeatedEncounters)) {
    return false;
  }

  return (
    value.version === SAVE_SCHEMA_VERSION &&
    isCheckpoint(value.checkpoint) &&
    isQuestStage(value.questStage) &&
    containsUniqueValues(value.sigils) &&
    isBlessing(value.blessing) &&
    isNonNegativeInteger(value.essence) &&
    containsUniqueValues(value.defeatedEncounters) &&
    typeof value.bossDefeated === "boolean" &&
    isNonNegativeInteger(value.playTimeSeconds)
  );
};

export const isSettings = (value: unknown): value is Settings =>
  isRecord(value) &&
  typeof value.vibrations === "boolean" &&
  typeof value.reducedMotion === "boolean" &&
  (value.handedness === "left" || value.handedness === "right");

export const createDefaultSave = (): SaveData => ({
  ...DEFAULT_SAVE,
  sigils: [],
  defeatedEncounters: [],
});

export const createDefaultSettings = (): Settings => ({ ...DEFAULT_SETTINGS });
