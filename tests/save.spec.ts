import { describe, expect, it } from "vitest";

import { SaveManager, type StorageLike } from "../src/game/save/SaveManager";
import {
  DEFAULT_SAVE,
  isSaveData,
  type SaveData,
} from "../src/game/save/schema";

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("save schema v1", () => {
  it("validates the compact v1 shape manually", () => {
    expect(isSaveData(DEFAULT_SAVE)).toBe(true);
    expect(isSaveData({ ...DEFAULT_SAVE, version: 2 })).toBe(false);
    expect(isSaveData({ ...DEFAULT_SAVE, checkpoint: "outside" })).toBe(false);
    expect(isSaveData({ ...DEFAULT_SAVE, essence: -1 })).toBe(false);
    expect(isSaveData({ ...DEFAULT_SAVE, sigils: ["ember", "ember"] })).toBe(false);
  });
});

describe("SaveManager", () => {
  it("starts a clean game and initializes both save slots", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage, "test-rpg");

    const save = manager.newGame();

    expect(save).toEqual(DEFAULT_SAVE);
    expect(JSON.parse(storage.getItem(manager.keys.current) ?? "null")).toEqual(DEFAULT_SAVE);
    expect(JSON.parse(storage.getItem(manager.keys.backup) ?? "null")).toEqual(DEFAULT_SAVE);
    expect(manager.hasSave()).toBe(true);
  });

  it("rotates the previous current save into the backup slot", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage);
    const initial = manager.newGame();
    const progressed: SaveData = {
      ...initial,
      questStage: "embers",
      sigils: ["ember"],
      essence: 12,
      playTimeSeconds: 90,
    };

    manager.save(progressed);

    expect(JSON.parse(storage.getItem(manager.keys.current) ?? "null")).toEqual(progressed);
    expect(JSON.parse(storage.getItem(manager.keys.backup) ?? "null")).toEqual(initial);
  });

  it("falls back to a valid backup and repairs a corrupt current slot", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage);
    const initial = manager.newGame();
    manager.save({ ...initial, essence: 25, questStage: "embers" });
    storage.setItem(manager.keys.current, "{broken json");

    const recovered = manager.load();

    expect(recovered).toEqual(initial);
    expect(JSON.parse(storage.getItem(manager.keys.current) ?? "null")).toEqual(initial);
  });

  it("returns null when neither slot contains a valid v1 save", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage);
    storage.setItem(manager.keys.current, JSON.stringify({ ...DEFAULT_SAVE, version: 0 }));
    storage.setItem(manager.keys.backup, JSON.stringify({ nope: true }));

    expect(manager.load()).toBeNull();
    expect(manager.hasSave()).toBe(false);
  });

  it("rejects invalid data before touching storage", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage);
    const invalid = { ...DEFAULT_SAVE, essence: -2 } as unknown as SaveData;

    expect(() => manager.save(invalid)).toThrow(TypeError);
    expect(manager.hasSave()).toBe(false);
  });

  it("keeps settings separate from game progress", () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager(storage);

    expect(manager.loadSettings()).toEqual({
      vibrations: true,
      reducedMotion: false,
      handedness: "right",
    });

    manager.saveSettings({
      vibrations: false,
      reducedMotion: true,
      handedness: "left",
    });
    manager.newGame();

    expect(manager.loadSettings()).toEqual({
      vibrations: false,
      reducedMotion: true,
      handedness: "left",
    });
    expect(manager.resetSettings()).toEqual({
      vibrations: true,
      reducedMotion: false,
      handedness: "right",
    });
  });

  it("does not expose stored arrays by reference", () => {
    const manager = new SaveManager(new MemoryStorage());
    const save = manager.newGame();
    save.sigils.push("client-only-change");

    const loaded = manager.load();
    expect(loaded?.sigils).toEqual([]);

    loaded?.defeatedEncounters.push("slime-01");
    expect(manager.load()?.defeatedEncounters).toEqual([]);
  });
});
