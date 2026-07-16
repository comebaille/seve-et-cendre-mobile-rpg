import Phaser from "phaser";
import { BossActor } from "../actors/BossActor";
import { EnemyActor, type EnemyCallbacks } from "../actors/EnemyActor";
import { PlayerActor, type PlayerAttack } from "../actors/PlayerActor";
import { normalized, withinCone } from "../combat/math";
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  PLAYER_BALANCE,
  WORLD_SCALE,
  WORLD_TILE_SIZE,
} from "../data/balance";
import SaveManager from "../save/SaveManager";
import { createDefaultSave, type Blessing, type SaveData } from "../save/schema";
import type {
  EncounterId,
  PlayerSnapshot,
  SessionStats,
  Vec2,
} from "../types";
import {
  buildLevelBlueprint,
  LEVEL_HEIGHT,
  LEVEL_WIDTH,
  type LevelBlueprint,
} from "../world/levelBlueprint";
import type { InputController } from "../../input/InputController";
import type { UiController } from "../../ui/UiController";

interface SceneInitData {
  autoStart?: boolean;
  save?: SaveData;
  stats?: SessionStats;
}

interface DialogueLine {
  speaker: string;
  text: string;
  portrait?: string;
}

interface ProjectileData {
  damage: number;
  expiresAt: number;
}

const ASSET_ROOT = "./assets/third-party/kenney-tiny-dungeon";
const DEFAULT_PORTRAIT = `${ASSET_ROOT}/Tiles/tile_0100.png`;

export class GameScene extends Phaser.Scene {
  private readonly ui: UiController;
  private readonly inputController: InputController;
  private readonly saves: SaveManager;

  private initData: SceneInitData = {};
  private level!: LevelBlueprint;
  private player!: PlayerActor;
  private wallLayer!: Phaser.Tilemaps.TilemapLayer;
  private npc!: Phaser.GameObjects.Sprite;
  private altar!: Phaser.GameObjects.Sprite;
  private portal: Phaser.GameObjects.Sprite | null = null;
  private boss: BossActor | null = null;
  private enemies!: Phaser.Physics.Arcade.Group;
  private projectiles!: Phaser.Physics.Arcade.Group;
  private gateObjects: Phaser.GameObjects.GameObject[] = [];
  private encounterMembers = new Map<EncounterId, Set<EnemyActor>>();
  private rewards = new Map<EncounterId, Phaser.GameObjects.Sprite>();
  private attackTokens = new Set<EnemyActor>();
  private saveData!: SaveData;
  private stats!: SessionStats;
  private running = false;
  private dialogueQueue: DialogueLine[] = [];
  private dialogueOpen = false;
  private bossAwake = false;
  private deathPending = false;
  private hudUpdateAt = 0;
  private sessionStartedAt = 0;
  private qaMode: string | null = null;

  constructor(ui: UiController, input: InputController, saves: SaveManager) {
    super({ key: "GameScene" });
    this.ui = ui;
    this.inputController = input;
    this.saves = saves;
  }

  init(data: SceneInitData): void {
    this.initData = data ?? {};
  }

  preload(): void {
    this.load.spritesheet("tiny", `${ASSET_ROOT}/Tilemap/tilemap_packed.png`, {
      frameWidth: 16,
      frameHeight: 16,
    });
  }

  create(): void {
    this.level = buildLevelBlueprint();
    this.running = false;
    this.dialogueQueue = [];
    this.dialogueOpen = false;
    this.boss = null;
    this.portal = null;
    this.bossAwake = false;
    this.deathPending = false;
    this.attackTokens.clear();
    this.encounterMembers.clear();
    this.rewards.clear();

    this.cameras.main.setBackgroundColor(0x100e1a);
    this.physics.world.setBounds(0, 0, LEVEL_WIDTH * WORLD_TILE_SIZE, LEVEL_HEIGHT * WORLD_TILE_SIZE);
    this.createTileLayers();
    this.createDecor();

    this.qaMode = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("qa") : null;
    const storedInitial = this.initData.save ?? this.saves.load() ?? createDefaultSave();
    const initial = this.qaMode ? this.createQaSave(this.qaMode) ?? storedInitial : storedInitial;
    this.saveData = this.cloneSave(initial);
    this.stats = this.initData.stats ?? {
      defeatedEnemies: 0,
      damageTaken: 0,
      deaths: 0,
      startedAt: Date.now(),
    };
    this.sessionStartedAt = performance.now();

    const spawn = this.saveData.checkpoint === "sanctum" ? this.level.sanctuarySpawn : this.level.playerSpawn;
    this.player = new PlayerActor(this, spawn.x, spawn.y);
    this.player.configureBlessing(this.saveData.blessing);
    if (this.qaMode === "blessing") this.player.setPosition(this.level.altar.x - 38, this.level.altar.y);
    if (this.qaMode === "boss") this.player.setPosition(41 * WORLD_TILE_SIZE, 15 * WORLD_TILE_SIZE);
    if (this.qaMode === "ending") this.player.setPosition(this.level.portal.x - 36, this.level.portal.y);
    this.cameras.main.setBounds(0, 0, LEVEL_WIDTH * WORLD_TILE_SIZE, LEVEL_HEIGHT * WORLD_TILE_SIZE);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.cameras.main.setDeadzone(70, 42);

    this.enemies = this.physics.add.group({ runChildUpdate: false });
    this.projectiles = this.physics.add.group({ maxSize: 24 });
    this.physics.add.collider(this.player, this.wallLayer);
    this.physics.add.collider(this.enemies, this.wallLayer);
    this.physics.add.collider(this.enemies, this.enemies);
    this.physics.add.collider(this.player, this.enemies);
    this.physics.add.collider(this.projectiles, this.wallLayer, (projectile) => projectile.destroy());
    this.physics.add.overlap(this.player, this.projectiles, (_player, projectile) => {
      const body = projectile as Phaser.Physics.Arcade.Image;
      const data = body.getData("projectile") as ProjectileData | undefined;
      if (!data) return;
      this.damagePlayer(data.damage, { x: body.x, y: body.y });
      body.destroy();
    });

    this.createGate();
    this.rebuildProgressionObjects();

    if (this.initData.autoStart || this.qaMode) this.beginSession();
    else this.showTitle();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.beforeShutdown());
  }

  update(time: number): void {
    if (!this.running || this.deathPending) return;
    const input = this.inputController.consume();
    this.player.updateMovement(time, input.movement);

    if (input.dash && this.player.tryDash(time, input.movement)) {
      this.vibrate(18);
      this.emitDashTrail();
    }
    if (input.attack) {
      const attack = this.player.tryAttack(time);
      if (attack) this.performPlayerAttack(attack);
    }
    if (input.interact) this.tryInteract();

    for (const child of this.enemies.getChildren()) {
      const enemy = child as EnemyActor;
      if (enemy.active) enemy.updateAI(time, this.player);
    }
    if (this.boss?.active) this.boss.updateAI(time, this.player);

    for (const child of this.projectiles.getChildren()) {
      const projectile = child as Phaser.Physics.Arcade.Image;
      const data = projectile.getData("projectile") as ProjectileData | undefined;
      if (data && time >= data.expiresAt) projectile.destroy();
    }

    this.updateRewardBobs(time);
    this.updateBossTrigger(time);
    if (time >= this.hudUpdateAt) {
      this.hudUpdateAt = time + 80;
      this.ui.updateHud(this.createSnapshot(time));
      if (import.meta.env.DEV) {
        document.documentElement.dataset.seveDebug = JSON.stringify(this.debugSnapshot());
      }
    }
  }

  startNewGame(): void {
    const save = this.saves.newGame();
    this.resumeIfPaused();
    this.scene.restart({ autoStart: true, save });
  }

  continueGame(): void {
    const save = this.saves.load();
    if (!save) {
      this.startNewGame();
      return;
    }
    this.resumeIfPaused();
    this.scene.restart({ autoStart: true, save });
  }

  pauseSession(): void {
    if (!this.running || this.dialogueOpen) return;
    this.running = false;
    this.inputController.enabled = false;
    this.saveProgress();
    this.ui.setSettings(this.saves.loadSettings());
    this.ui.showPause(true);
    this.scene.pause();
  }

  resumeSession(): void {
    this.scene.resume();
    this.running = true;
    this.inputController.enabled = true;
    this.ui.showGameplay();
  }

  quitToTitle(): void {
    this.saveProgress();
    this.resumeIfPaused();
    this.scene.restart({ autoStart: false, save: this.saveData });
  }

  chooseBlessing(blessing: Exclude<Blessing, null>): void {
    if (this.saveData.sigils.length < 3 || this.saveData.blessing) return;
    this.saveData.blessing = blessing;
    this.saveData.checkpoint = "sanctum";
    this.saveData.questStage = "boss";
    this.player.configureBlessing(blessing);
    this.player.setCheckpointPosition(this.level.sanctuarySpawn);
    this.openGate();
    this.saveProgress();
    this.running = true;
    this.inputController.enabled = true;
    this.physics.world.resume();
    this.ui.showGameplay();
    this.ui.toast("Le sanctuaire s’ouvre. Le Cerf-Cendre t’attend.");
    this.vibrate([30, 40, 45]);
  }

  advanceDialogue(): void {
    if (!this.dialogueOpen) return;
    const next = this.dialogueQueue.shift();
    if (next) {
      this.ui.showDialogue(next.speaker, next.text, next.portrait ?? DEFAULT_PORTRAIT);
      return;
    }

    this.dialogueOpen = false;
    this.ui.hideDialogue();
    if (this.saveData.questStage === "intro") {
      this.saveData.questStage = "embers";
      this.saveProgress();
      this.ui.toast("Quête : rallume les trois Braises-Cœurs");
    }
    this.running = true;
    this.inputController.enabled = true;
    this.physics.world.resume();
  }

  restartFromEnding(): void {
    this.startNewGame();
  }

  titleFromEnding(): void {
    this.resumeIfPaused();
    this.scene.restart({ autoStart: false, save: this.saveData });
  }

  applySettings(): void {
    const settings = this.saves.loadSettings();
    this.ui.setSettings(settings);
  }

  private createTileLayers(): void {
    const floorMap = this.make.tilemap({
      data: this.level.floorLayer,
      tileWidth: 16,
      tileHeight: 16,
    });
    const floorTileset = floorMap.addTilesetImage("tiny-floor", "tiny", 16, 16, 0, 0, 0);
    if (!floorTileset) throw new Error("Tiny Dungeon floor tileset failed to initialize");
    const floorLayer = floorMap.createLayer(0, floorTileset, 0, 0);
    if (!floorLayer) throw new Error("Floor layer failed to initialize");
    floorLayer.setScale(WORLD_SCALE).setDepth(0);

    const wallMap = this.make.tilemap({
      data: this.level.wallLayer,
      tileWidth: 16,
      tileHeight: 16,
    });
    const wallTileset = wallMap.addTilesetImage("tiny-walls", "tiny", 16, 16, 0, 0, 0);
    if (!wallTileset) throw new Error("Tiny Dungeon wall tileset failed to initialize");
    const wallLayer = wallMap.createLayer(0, wallTileset, 0, 0);
    if (!wallLayer) throw new Error("Wall layer failed to initialize");
    this.wallLayer = wallLayer;
    this.wallLayer.setScale(WORLD_SCALE).setDepth(8);
    this.wallLayer.setCollision([1, 37, 38]);
  }

  private createDecor(): void {
    for (const decor of this.level.decor) {
      this.add
        .image(decor.x, decor.y, "tiny", decor.frame)
        .setScale(decor.scale ?? WORLD_SCALE)
        .setDepth(decor.depth ?? 9);
    }
    this.npc = this.add.sprite(this.level.npc.x, this.level.npc.y, "tiny", 100).setScale(2).setDepth(18);
    this.add
      .text(this.level.npc.x, this.level.npc.y - 24, "L’ANCIENNE", {
        color: "#dbc894",
        fontFamily: "monospace",
        fontSize: "7px",
        stroke: "#171525",
        strokeThickness: 2,
      })
      .setOrigin(0.5)
      .setDepth(19);
    this.altar = this.add.sprite(this.level.altar.x, this.level.altar.y, "tiny", 68).setScale(2.4).setDepth(10);
    this.tweens.add({
      targets: this.altar,
      y: this.altar.y - 3,
      duration: 950,
      yoyo: true,
      repeat: -1,
      ease: "Sine.inOut",
    });
  }

  private createGate(): void {
    if (this.saveData?.blessing) return;
    const frames = [77, 78, 77];
    for (let index = 0; index < frames.length; index += 1) {
      const gate = this.physics.add
        .staticImage(this.level.gate.x, this.level.gate.y + (index - 1) * 25, "tiny", frames[index] ?? 77)
        .setScale(2)
        .setDepth(23)
        .refreshBody();
      this.gateObjects.push(gate);
      this.physics.add.collider(this.player, gate);
      this.physics.add.collider(this.enemies, gate);
    }
  }

  private openGate(): void {
    for (const gate of this.gateObjects) gate.destroy();
    this.gateObjects = [];
    this.cameras.main.flash(220, 243, 182, 91);
  }

  private rebuildProgressionObjects(): void {
    for (const encounter of this.level.encounters) {
      if (this.saveData.sigils.includes(encounter.sigil)) {
        this.createClaimedFlame(encounter.x, encounter.y);
      } else if (this.saveData.defeatedEncounters.includes(encounter.id)) {
        this.createReward(encounter.id);
      } else {
        this.spawnEncounter(encounter.id);
      }
    }

    if (this.saveData.blessing) this.openGate();
    if (this.saveData.bossDefeated) this.createPortal();
  }

  private spawnEncounter(id: EncounterId): void {
    const definition = this.level.encounters.find((encounter) => encounter.id === id);
    if (!definition) return;
    const members = new Set<EnemyActor>();
    this.encounterMembers.set(id, members);
    const callbacks: EnemyCallbacks = {
      claimAttackToken: (enemy) => this.claimAttackToken(enemy),
      releaseAttackToken: (enemy) => this.attackTokens.delete(enemy),
      hitPlayer: (damage, source) => this.damagePlayer(damage, source),
      spawnProjectile: (enemy, direction, damage) => this.spawnProjectile(enemy, direction, damage),
      onDefeated: (enemy) => this.onEnemyDefeated(enemy),
      hasLineOfSight: (fromX, fromY, toX, toY) => this.level.hasLineOfSight(fromX, fromY, toX, toY),
    };
    for (const spawn of definition.enemies) {
      const enemy = new EnemyActor(this, spawn.x, spawn.y, spawn.kind, id, callbacks);
      members.add(enemy);
      this.enemies.add(enemy);
    }
  }

  private claimAttackToken(enemy: EnemyActor): boolean {
    if (this.attackTokens.has(enemy)) return true;
    if (this.attackTokens.size >= 2) return false;
    this.attackTokens.add(enemy);
    return true;
  }

  private onEnemyDefeated(enemy: EnemyActor): void {
    this.attackTokens.delete(enemy);
    this.stats.defeatedEnemies += 1;
    this.saveData.essence += enemy.spec.essence;
    const members = this.encounterMembers.get(enemy.encounterId);
    members?.delete(enemy);
    this.emitImpact(enemy.x, enemy.y, 0x5bd6a2);
    if (members && members.size === 0) {
      if (!this.saveData.defeatedEncounters.includes(enemy.encounterId)) {
        this.saveData.defeatedEncounters.push(enemy.encounterId);
      }
      this.createReward(enemy.encounterId);
      this.ui.toast("Le gardien tombe. Une Braise-Cœur apparaît.");
      this.vibrate([20, 30, 30]);
    }
    this.saveProgress();
  }

  private createReward(id: EncounterId): void {
    if (this.rewards.has(id)) return;
    const definition = this.level.encounters.find((encounter) => encounter.id === id);
    if (!definition) return;
    const reward = this.add.sprite(definition.x, definition.y, "tiny", 19).setScale(2.4).setDepth(28);
    reward.setData("baseY", definition.y);
    reward.setData("encounter", id);
    this.rewards.set(id, reward);
    this.add
      .text(definition.x, definition.y - 28, "AGIR", {
        color: "#fff0bd",
        fontFamily: "monospace",
        fontSize: "7px",
        stroke: "#171525",
        strokeThickness: 2,
      })
      .setName(`reward-label-${id}`)
      .setOrigin(0.5)
      .setDepth(29);
  }

  private createClaimedFlame(x: number, y: number): void {
    this.add.sprite(x, y, "tiny", 7).setScale(2).setAlpha(0.72).setDepth(13);
  }

  private updateRewardBobs(time: number): void {
    for (const [id, reward] of this.rewards) {
      const baseY = reward.getData("baseY") as number;
      reward.setY(baseY + Math.sin(time * 0.004 + reward.x) * 3);
      const label = this.children.getByName(`reward-label-${id}`) as Phaser.GameObjects.Text | null;
      label?.setPosition(reward.x, reward.y - 28);
    }
  }

  private collectReward(id: EncounterId): void {
    const definition = this.level.encounters.find((encounter) => encounter.id === id);
    const reward = this.rewards.get(id);
    if (!definition || !reward || this.saveData.sigils.includes(definition.sigil)) return;
    reward.destroy();
    this.rewards.delete(id);
    this.children.getByName(`reward-label-${id}`)?.destroy();
    this.saveData.sigils.push(definition.sigil);
    this.saveData.essence += 25;
    this.createClaimedFlame(definition.x, definition.y);
    this.emitImpact(definition.x, definition.y, 0xf3b65b);
    this.saveProgress();
    this.ui.toast(`${definition.label} rallumée · ${this.saveData.sigils.length}/3`);
    this.vibrate([24, 30, 42]);
    if (this.saveData.sigils.length === 3) {
      this.saveData.questStage = "blessing";
      this.saveProgress();
      this.time.delayedCall(450, () => this.ui.toast("Les trois braises répondent. Retourne à l’autel."));
    }
  }

  private tryInteract(): void {
    if (this.dialogueOpen) {
      this.advanceDialogue();
      return;
    }

    for (const [id, reward] of this.rewards) {
      if (Phaser.Math.Distance.Between(this.player.x, this.player.y, reward.x, reward.y) <= 44) {
        this.collectReward(id);
        return;
      }
    }

    if (Phaser.Math.Distance.BetweenPoints(this.player, this.npc) <= 48) {
      const message =
        this.saveData.sigils.length === 0
          ? "Les trois gardiens retiennent encore les Braises-Cœurs. Lis leur signe, puis frappe."
          : this.saveData.sigils.length < 3
            ? `Tu portes ${this.saveData.sigils.length} braise${this.saveData.sigils.length > 1 ? "s" : ""}. Le sanctuaire en attend trois.`
            : "L’autel t’attend à l’est. Choisis ce qui doit survivre en toi.";
      this.openDialogue([{ speaker: "L’Ancienne", text: message }]);
      return;
    }

    if (Phaser.Math.Distance.BetweenPoints(this.player, this.altar) <= 56) {
      if (this.saveData.sigils.length < 3) {
        this.ui.toast(`L’autel reste muet · ${this.saveData.sigils.length}/3 braises`);
      } else if (!this.saveData.blessing) {
        this.running = false;
        this.inputController.enabled = false;
        this.physics.world.pause();
        this.ui.showBlessings();
      } else {
        this.ui.toast("Ta bénédiction est scellée. Passe la porte orientale.");
      }
      return;
    }

    if (this.portal && Phaser.Math.Distance.BetweenPoints(this.player, this.portal) <= 55) {
      this.completeGame();
      return;
    }

    if (!this.saveData.blessing && Phaser.Math.Distance.BetweenPoints(this.player, this.level.gate) <= 68) {
      this.ui.toast("Trois braises et une bénédiction ouvriront cette porte.");
    }
  }

  private performPlayerAttack(attack: PlayerAttack): void {
    const aimDirection = this.findAimAssistDirection(attack.direction);
    this.player.facing.set(aimDirection.x, aimDirection.y);
    const angle = Phaser.Math.RadToDeg(Math.atan2(aimDirection.y, aimDirection.x));
    const sword = this.add
      .image(
        this.player.x + aimDirection.x * 22,
        this.player.y + aimDirection.y * 22,
        "tiny",
        104,
      )
      .setScale(2)
      .setAngle(angle + 45)
      .setDepth(34);
    this.tweens.add({
      targets: sword,
      angle: angle + 125,
      alpha: 0.15,
      scale: 2.35,
      duration: 145,
      ease: "Steps",
      onComplete: () => sword.destroy(),
    });

    let hits = 0;
    for (const child of this.enemies.getChildren()) {
      const enemy = child as EnemyActor;
      if (!enemy.active) continue;
      if (!withinCone(this.player, aimDirection, enemy, PLAYER_BALANCE.attackRange + 10, PLAYER_BALANCE.attackArcDeg)) continue;
      const knockback = normalized({ x: enemy.x - this.player.x, y: enemy.y - this.player.y });
      enemy.takeDamage(attack.damage, knockback);
      this.emitImpact(enemy.x, enemy.y, 0xffffff);
      hits += 1;
    }
    if (
      this.boss?.active &&
      withinCone(this.player, aimDirection, this.boss, PLAYER_BALANCE.attackRange + 16, PLAYER_BALANCE.attackArcDeg)
    ) {
      const knockback = normalized({ x: this.boss.x - this.player.x, y: this.boss.y - this.player.y });
      this.boss.takeDamage(attack.damage, knockback);
      this.emitImpact(this.boss.x, this.boss.y, 0xffe3aa);
      hits += 1;
    }
    if (hits > 0) {
      this.vibrate(12);
      if (!this.saves.loadSettings().reducedMotion) this.cameras.main.shake(50, 0.0035);
    }
  }

  private findAimAssistDirection(fallback: Vec2): Vec2 {
    let target: { x: number; y: number } | null = null;
    let bestDistance = Infinity;
    const candidates: Array<{ x: number; y: number }> = this.enemies
      .getChildren()
      .filter((child) => (child as EnemyActor).active)
      .map((child) => child as EnemyActor);
    if (this.boss?.active) candidates.push(this.boss);

    for (const candidate of candidates) {
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, candidate.x, candidate.y);
      if (distance >= bestDistance || distance > PLAYER_BALANCE.aimAssistRange) continue;
      if (!withinCone(this.player, fallback, candidate, PLAYER_BALANCE.aimAssistRange, PLAYER_BALANCE.aimAssistArcDeg * 2)) continue;
      bestDistance = distance;
      target = candidate;
    }
    return target ? normalized({ x: target.x - this.player.x, y: target.y - this.player.y }, fallback) : fallback;
  }

  private spawnProjectile(enemy: EnemyActor, direction: Vec2, damage: number): void {
    const projectile = this.physics.add.image(enemy.x, enemy.y, "tiny", 126).setScale(1.35).setDepth(25);
    projectile.setCircle(4, 4, 4);
    projectile.setVelocity(direction.x * 126, direction.y * 126);
    projectile.setData("projectile", { damage, expiresAt: this.time.now + 1600 } satisfies ProjectileData);
    this.projectiles.add(projectile);
  }

  private damagePlayer(damage: number, source: Vec2): void {
    const now = this.time.now;
    const applied = this.player.takeDamage(damage, now);
    if (applied === 0) return;
    this.stats.damageTaken += applied;
    const knockback = normalized({ x: this.player.x - source.x, y: this.player.y - source.y });
    this.player.setVelocity(knockback.x * 105, knockback.y * 105);
    this.emitImpact(this.player.x, this.player.y, 0xdf5b67);
    this.vibrate([25, 30, 25]);
    if (!this.saves.loadSettings().reducedMotion) this.cameras.main.shake(90, 0.007);
    if (this.player.hp <= 0) this.handleDeath();
  }

  private handleDeath(): void {
    if (this.deathPending) return;
    this.deathPending = true;
    this.running = false;
    this.inputController.enabled = false;
    this.stats.deaths += 1;
    this.saveProgress();
    this.player.setVelocity(0, 0);
    this.player.setTint(0x8b6a83);
    this.cameras.main.fade(650, 15, 11, 23);
    this.ui.toast("Maë se réveille au dernier fanal…");
    this.time.delayedCall(760, () => {
      this.scene.restart({ autoStart: true, save: this.saveData, stats: this.stats });
    });
  }

  private updateBossTrigger(now: number): void {
    if (this.saveData.bossDefeated || !this.saveData.blessing || this.bossAwake) return;
    if (this.player.x < 40 * WORLD_TILE_SIZE) return;
    this.bossAwake = true;
    this.spawnBoss(now);
  }

  private spawnBoss(now: number): void {
    this.boss = new BossActor(this, this.level.bossSpawn.x, this.level.bossSpawn.y, {
      hitPlayer: (damage, source) => this.damagePlayer(damage, source),
      spawnRoots: (positions, damage, delayMs) => this.spawnRoots(positions, damage, delayMs),
      onHealthChanged: (hp, maxHp) => this.ui.showBoss(hp, maxHp),
      onDefeated: () => this.onBossDefeated(),
    });
    this.physics.add.collider(this.boss, this.wallLayer);
    this.physics.add.collider(this.player, this.boss);
    this.ui.showBoss(this.boss.hp, this.boss.maxHp);
    this.ui.toast("LE CERF-CENDRE S’ÉVEILLE");
    this.cameras.main.flash(260, 111, 50, 65);
    this.boss.awaken(now);
  }

  private spawnRoots(positions: Vec2[], damage: number, delayMs: number): void {
    for (const position of positions) {
      const clamped = {
        x: Phaser.Math.Clamp(position.x, 40 * WORLD_TILE_SIZE, 55 * WORLD_TILE_SIZE),
        y: Phaser.Math.Clamp(position.y, 7 * WORLD_TILE_SIZE, 24 * WORLD_TILE_SIZE),
      };
      const marker = this.add
        .circle(clamped.x, clamped.y, 15, 0xdf5b67, 0.15)
        .setStrokeStyle(2, 0xf3b65b, 0.95)
        .setDepth(14);
      const symbol = this.add
        .text(clamped.x, clamped.y, "✣", {
          color: "#fff0bd",
          fontFamily: "monospace",
          fontSize: "13px",
          stroke: "#3d1f30",
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(15);
      this.tweens.add({ targets: [marker, symbol], scale: 1.35, duration: delayMs, ease: "Linear" });
      this.time.delayedCall(delayMs, () => {
        if (marker.active && Phaser.Math.Distance.BetweenPoints(this.player, clamped) <= 21) {
          this.damagePlayer(damage, clamped);
        }
        if (marker.active) marker.destroy();
        if (symbol.active) symbol.destroy();
        this.emitImpact(clamped.x, clamped.y, 0x5bd6a2);
      });
    }
  }

  private onBossDefeated(): void {
    this.saveData.bossDefeated = true;
    this.saveData.questStage = "complete";
    this.saveProgress();
    this.ui.hideBoss();
    this.createPortal();
    this.ui.toast("Le Cerf-Cendre est vaincu. Traverse le fanal restauré.");
    this.cameras.main.flash(600, 91, 214, 162);
    this.vibrate([35, 45, 35, 45, 70]);
  }

  private createPortal(): void {
    if (this.portal) return;
    this.portal = this.add.sprite(this.level.portal.x, this.level.portal.y, "tiny", 68).setScale(3).setDepth(16);
    this.portal.setTint(0x7affe0);
    this.tweens.add({
      targets: this.portal,
      angle: 360,
      duration: 2800,
      repeat: -1,
      ease: "Linear",
    });
    this.add
      .text(this.level.portal.x, this.level.portal.y - 32, "AGIR", {
        color: "#bffff0",
        fontFamily: "monospace",
        fontSize: "8px",
        stroke: "#171525",
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(17);
  }

  private completeGame(): void {
    this.running = false;
    this.inputController.enabled = false;
    this.saveProgress();
    this.ui.showEnding({ ...this.stats });
  }

  persistNow(): void {
    if (this.saveData) this.saveProgress();
  }

  debugSnapshot(): Readonly<Record<string, unknown>> {
    return {
      running: this.running,
      player: this.player
        ? { x: Math.round(this.player.x * 10) / 10, y: Math.round(this.player.y * 10) / 10, hp: this.player.hp }
        : null,
      questStage: this.saveData?.questStage ?? null,
      sigils: this.saveData ? [...this.saveData.sigils] : [],
      enemies: this.enemies?.countActive(true) ?? 0,
      boss: this.boss?.active ? { hp: this.boss.hp, state: this.boss.state } : null,
      projectiles: this.projectiles?.countActive(true) ?? 0,
    };
  }

  private beginSession(): void {
    if (this.saveData.questStage === "complete" && this.saveData.bossDefeated) {
      this.running = true;
      this.inputController.enabled = true;
      this.ui.showGameplay();
      this.ui.toast("Le fanal restauré t’attend dans le sanctuaire.");
      return;
    }

    this.running = true;
    this.inputController.enabled = true;
    this.ui.showGameplay();
    this.ui.updateHud(this.createSnapshot(this.time.now));
    if (this.saveData.questStage === "intro") {
      this.openDialogue([
        {
          speaker: "L’Ancienne",
          text: "Maë… le Sanctuaire de Sève se change en pierre. Trois Braises-Cœurs respirent encore dans ses salles.",
        },
        {
          speaker: "L’Ancienne",
          text: "Observe le signe au-dessus d’un gardien avant son coup. Une ruée traverse le danger, pas les murs.",
        },
        {
          speaker: "Maë",
          text: "Je rallumerai les braises. Et je ramènerai l’aube derrière cette porte.",
          portrait: `${ASSET_ROOT}/Tiles/tile_0098.png`,
        },
      ]);
    }
  }

  private showTitle(): void {
    this.running = false;
    this.inputController.enabled = false;
    this.physics.world.pause();
    this.ui.hideBoss();
    this.ui.setContinueAvailable(this.saves.hasSave());
    this.ui.showTitle();
  }

  private openDialogue(lines: DialogueLine[]): void {
    if (lines.length === 0) return;
    this.dialogueQueue = [...lines];
    this.dialogueOpen = true;
    this.running = false;
    this.inputController.enabled = false;
    this.physics.world.pause();
    this.advanceDialogue();
  }

  private createSnapshot(time: number): PlayerSnapshot {
    const sigils = this.saveData.sigils.length;
    const quest = this.questCopy();
    return {
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      dashRatio: this.player.getDashRatio(time),
      sigils,
      essence: this.saveData.essence,
      questTitle: quest.title,
      questDetail: quest.detail,
    };
  }

  private questCopy(): { title: string; detail: string } {
    if (this.saveData.questStage === "complete") {
      return { title: "Aube retrouvée", detail: "Traverse le fanal restauré." };
    }
    if (this.saveData.questStage === "boss") {
      return { title: "Le Cerf-Cendre", detail: "Entre dans le sanctuaire oriental." };
    }
    if (this.saveData.questStage === "blessing") {
      return { title: "Les trois braises", detail: "Retourne à l’autel et choisis." };
    }
    if (this.saveData.questStage === "intro") {
      return { title: "Un dernier fanal", detail: "Écoute l’Ancienne." };
    }
    return {
      title: "Les Braises-Cœurs",
      detail: `Gardiens apaisés : ${this.saveData.sigils.length}/3`,
    };
  }

  private saveProgress(): void {
    if (!this.saveData) return;
    const elapsed = Math.max(0, Math.floor((performance.now() - this.sessionStartedAt) / 1000));
    this.saveData.playTimeSeconds += elapsed;
    this.sessionStartedAt = performance.now();
    this.saveData = this.saves.save(this.saveData);
  }

  private beforeShutdown(): void {
    if (this.running && this.saveData) this.saveProgress();
    this.inputController.reset();
    this.ui.hideBoss();
  }

  private resumeIfPaused(): void {
    if (this.scene.isPaused()) this.scene.resume();
    this.physics.world.resume();
  }

  private vibrate(pattern: number | number[]): void {
    if (!this.saves.loadSettings().vibrations) return;
    navigator.vibrate?.(pattern);
  }

  private emitImpact(x: number, y: number, tint: number): void {
    for (let index = 0; index < 4; index += 1) {
      const angle = (Math.PI * 2 * index) / 4 + Math.random() * 0.4;
      const shard = this.add.image(x, y, "tiny", 0).setScale(0.65).setTint(tint).setDepth(38);
      this.tweens.add({
        targets: shard,
        x: x + Math.cos(angle) * Phaser.Math.Between(10, 20),
        y: y + Math.sin(angle) * Phaser.Math.Between(10, 20),
        alpha: 0,
        duration: 190,
        ease: "Steps",
        onComplete: () => shard.destroy(),
      });
    }
  }

  private emitDashTrail(): void {
    const ghost = this.add
      .image(this.player.x, this.player.y, "tiny", 98)
      .setFlipX(this.player.flipX)
      .setScale(2)
      .setTint(0x5bd6a2)
      .setAlpha(0.55)
      .setDepth(17);
    this.tweens.add({
      targets: ghost,
      alpha: 0,
      scale: 2.4,
      duration: 180,
      ease: "Steps",
      onComplete: () => ghost.destroy(),
    });
  }

  private cloneSave(save: SaveData): SaveData {
    return {
      ...save,
      sigils: [...save.sigils],
      defeatedEncounters: [...save.defeatedEncounters],
    };
  }

  private createQaSave(mode: string): SaveData | null {
    const completeEncounters: EncounterId[] = ["north-heart", "south-heart", "center-heart"];
    const completeSigils = ["ember", "root", "sap"];
    if (mode === "blessing") {
      return {
        ...createDefaultSave(),
        questStage: "blessing",
        defeatedEncounters: completeEncounters,
        sigils: completeSigils,
      };
    }
    if (mode === "boss") {
      return {
        ...createDefaultSave(),
        checkpoint: "sanctum",
        questStage: "boss",
        blessing: "blade",
        defeatedEncounters: completeEncounters,
        sigils: completeSigils,
      };
    }
    if (mode === "ending") {
      return {
        ...createDefaultSave(),
        checkpoint: "sanctum",
        questStage: "complete",
        blessing: "blade",
        defeatedEncounters: completeEncounters,
        sigils: completeSigils,
        bossDefeated: true,
      };
    }
    return null;
  }
}

export const GAME_CONFIG = {
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
} as const;
