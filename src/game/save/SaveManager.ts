import {
  createDefaultSave,
  createDefaultSettings,
  isSaveData,
  isSettings,
  type SaveData,
  type Settings,
  type SettingsPatch,
} from "./schema";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveKeys {
  current: string;
  backup: string;
  settings: string;
}

export const DEFAULT_SAVE_PREFIX = "pixel-rpg";

const browserStorage = (): StorageLike => {
  const storage = (globalThis as typeof globalThis & { localStorage?: StorageLike }).localStorage;

  if (!storage) {
    throw new Error("localStorage is unavailable; inject a StorageLike instance");
  }

  return storage;
};

const parseSave = (raw: string | null): SaveData | null => {
  if (raw === null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    return isSaveData(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const parseSettings = (raw: string | null): Settings | null => {
  if (raw === null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    return isSettings(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const cloneSave = (save: SaveData): SaveData => ({
  ...save,
  sigils: [...save.sigils],
  defeatedEncounters: [...save.defeatedEncounters],
});

/**
 * Two-slot local persistence. Game saves and accessibility settings never share
 * a key, so starting a new game cannot reset the player's preferences.
 */
export class SaveManager {
  readonly keys: Readonly<SaveKeys>;
  private readonly storage: StorageLike;

  constructor(
    storage: StorageLike = browserStorage(),
    keyPrefix = DEFAULT_SAVE_PREFIX,
  ) {
    if (keyPrefix.trim().length === 0) {
      throw new RangeError("Save key prefix cannot be empty");
    }

    this.storage = storage;
    this.keys = Object.freeze({
      current: `${keyPrefix}:save:current`,
      backup: `${keyPrefix}:save:backup`,
      settings: `${keyPrefix}:settings`,
    });
  }

  newGame(): SaveData {
    this.clearGame();
    return this.save(createDefaultSave());
  }

  save(data: SaveData): SaveData {
    if (!isSaveData(data)) {
      throw new TypeError("Cannot persist invalid v1 save data");
    }

    const snapshot = cloneSave(data);
    const serialized = JSON.stringify(snapshot);
    const previous = parseSave(this.storage.getItem(this.keys.current));

    this.storage.setItem(this.keys.current, serialized);
    this.storage.setItem(
      this.keys.backup,
      previous === null ? serialized : JSON.stringify(previous),
    );

    return cloneSave(snapshot);
  }

  load(): SaveData | null {
    const current = parseSave(this.storage.getItem(this.keys.current));
    if (current !== null) {
      return cloneSave(current);
    }

    const backup = parseSave(this.storage.getItem(this.keys.backup));
    if (backup === null) {
      return null;
    }

    // Self-heal the primary slot. A read still succeeds if storage is read-only.
    try {
      this.storage.setItem(this.keys.current, JSON.stringify(backup));
    } catch {
      // The validated backup remains usable for this session.
    }

    return cloneSave(backup);
  }

  hasSave(): boolean {
    return (
      parseSave(this.storage.getItem(this.keys.current)) !== null ||
      parseSave(this.storage.getItem(this.keys.backup)) !== null
    );
  }

  clearGame(): void {
    this.storage.removeItem(this.keys.current);
    this.storage.removeItem(this.keys.backup);
  }

  loadSettings(): Settings {
    const settings = parseSettings(this.storage.getItem(this.keys.settings));
    return settings === null ? createDefaultSettings() : { ...settings };
  }

  saveSettings(patch: SettingsPatch): Settings {
    const candidate: unknown = { ...this.loadSettings(), ...patch };
    if (!isSettings(candidate)) {
      throw new TypeError("Cannot persist invalid settings");
    }

    const settings: Settings = {
      vibrations: candidate.vibrations,
      reducedMotion: candidate.reducedMotion,
      handedness: candidate.handedness,
    };
    this.storage.setItem(this.keys.settings, JSON.stringify(settings));
    return { ...settings };
  }

  resetSettings(): Settings {
    this.storage.removeItem(this.keys.settings);
    return createDefaultSettings();
  }
}

export default SaveManager;
