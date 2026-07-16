import Phaser from "phaser";
import { distanceSquared, normalized } from "../combat/math";
import { BOSS_BALANCE } from "../data/balance";
import type { Vec2 } from "../types";
import type { PlayerActor } from "./PlayerActor";

type BossState = "idle" | "chase" | "windup" | "attack" | "recover" | "dead";
type BossAttack = "sweep" | "charge" | "roots";

export interface BossCallbacks {
  hitPlayer: (damage: number, source: Vec2) => void;
  spawnRoots: (positions: Vec2[], damage: number, delayMs: number) => void;
  onHealthChanged: (hp: number, maxHp: number) => void;
  onDefeated: () => void;
}

export class BossActor extends Phaser.Physics.Arcade.Sprite {
  readonly maxHp = BOSS_BALANCE.hp;
  hp: number = BOSS_BALANCE.hp;
  state: BossState = "idle";

  private readonly callbacks: BossCallbacks;
  private readonly warning: Phaser.GameObjects.Text;
  private readonly telegraph: Phaser.GameObjects.Arc;
  private stateStartedAt = 0;
  private nextAttackAt = 0;
  private currentAttack: BossAttack = "sweep";
  private sequenceIndex = 0;
  private attackApplied = false;
  private lockedDirection: Vec2 = { x: -1, y: 0 };

  constructor(scene: Phaser.Scene, x: number, y: number, callbacks: BossCallbacks) {
    super(scene, x, y, "tiny", BOSS_BALANCE.frame);
    this.callbacks = callbacks;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setScale(3);
    this.setDepth(24);
    this.setSize(12, 11);
    this.setOffset(2, 4);
    this.setCollideWorldBounds(true);

    this.warning = scene.add
      .text(x, y - 34, "!", {
        color: "#fff0bd",
        fontFamily: "monospace",
        fontSize: "18px",
        fontStyle: "bold",
        stroke: "#391c2c",
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setVisible(false);
    this.telegraph = scene.add
      .circle(x, y, 34, 0xf3b65b, 0)
      .setStrokeStyle(3, 0xf3b65b, 1)
      .setDepth(12)
      .setVisible(false);
  }

  awaken(now: number): void {
    if (this.state !== "idle") return;
    this.enterState("chase", now);
    this.nextAttackAt = now + 700;
    this.callbacks.onHealthChanged(this.hp, this.maxHp);
  }

  updateAI(now: number, player: PlayerActor): void {
    if (!this.active || this.state === "idle" || this.state === "dead") return;
    this.warning.setPosition(this.x, this.y - 34 - Math.sin(now * 0.012) * 2);
    this.telegraph.setPosition(this.x, this.y);

    if (this.state === "windup") {
      this.updateWindup(now, player);
      return;
    }
    if (this.state === "attack") {
      this.updateAttack(now, player);
      return;
    }
    if (this.state === "recover") {
      this.setVelocity(0, 0);
      const recovery = this.currentAttack === "charge" ? 1300 : this.currentAttack === "roots" ? 1120 : 900;
      const phaseMultiplier = this.hp / this.maxHp <= BOSS_BALANCE.phaseTwoRatio ? 0.82 : 1;
      if (now - this.stateStartedAt >= recovery * phaseMultiplier) {
        this.enterState("chase", now);
        this.nextAttackAt = now + 180;
      }
      return;
    }

    const toPlayer = { x: player.x - this.x, y: player.y - this.y };
    const distance = Math.hypot(toPlayer.x, toPlayer.y);
    if (now >= this.nextAttackAt && (distance <= 92 || this.sequenceIndex % 3 === 1)) {
      this.beginAttack(now, toPlayer);
      return;
    }

    const direction = normalized(toPlayer);
    const speed = distance > 58 ? BOSS_BALANCE.speed : distance < 36 ? -BOSS_BALANCE.speed * 0.45 : 0;
    this.setVelocity(direction.x * speed, direction.y * speed);
    this.setFlipX(direction.x < -0.1);
  }

  takeDamage(amount: number, knockback: Vec2): boolean {
    if (!this.active || this.state === "dead") return false;
    this.hp = Math.max(0, this.hp - Math.max(1, Math.round(amount)));
    this.callbacks.onHealthChanged(this.hp, this.maxHp);
    this.setTintFill(0xffffff);
    this.scene.time.delayedCall(85, () => {
      if (this.active && this.state !== "windup") this.clearTint();
    });

    if (this.hp <= 0) {
      this.die();
      return true;
    }
    if (this.state === "chase") this.setVelocity(knockback.x * 35, knockback.y * 35);
    return false;
  }

  private beginAttack(now: number, toPlayer: Vec2): void {
    const sequence: BossAttack[] = ["sweep", "charge", "roots", "sweep", "roots", "charge"];
    this.currentAttack = sequence[this.sequenceIndex % sequence.length] ?? "sweep";
    this.sequenceIndex += 1;
    this.lockedDirection = normalized(toPlayer, this.lockedDirection);
    this.attackApplied = false;
    this.setVelocity(0, 0);
    this.setTint(0xf3b65b);
    this.warning.setText(this.currentAttack === "charge" ? "↠" : this.currentAttack === "roots" ? "✣" : "!");
    this.warning.setVisible(true);
    this.telegraph.setRadius(this.currentAttack === "sweep" ? 40 : this.currentAttack === "charge" ? 24 : 32);
    this.telegraph.setVisible(true);
    this.enterState("windup", now);
  }

  private updateWindup(now: number, player: PlayerActor): void {
    this.setVelocity(0, 0);
    const windup =
      this.currentAttack === "sweep"
        ? BOSS_BALANCE.sweepWindupMs
        : this.currentAttack === "charge"
          ? BOSS_BALANCE.chargeWindupMs
          : BOSS_BALANCE.rootWindupMs;
    const progress = Phaser.Math.Clamp((now - this.stateStartedAt) / windup, 0, 1);
    if (progress < 0.65) {
      this.lockedDirection = normalized({ x: player.x - this.x, y: player.y - this.y }, this.lockedDirection);
    }
    this.warning.setScale(1 + Math.sin(progress * Math.PI * 6) * 0.15);
    this.telegraph.setScale(0.72 + progress * 0.38);
    if (progress < 1) return;

    this.warning.setVisible(false);
    this.telegraph.setVisible(false);
    this.clearTint();
    this.enterState("attack", now);

    if (this.currentAttack === "charge") {
      this.setVelocity(this.lockedDirection.x * 185, this.lockedDirection.y * 185);
    } else if (this.currentAttack === "roots") {
      const phaseTwo = this.hp / this.maxHp <= BOSS_BALANCE.phaseTwoRatio;
      const count = phaseTwo ? 5 : 3;
      const positions: Vec2[] = [];
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 + (phaseTwo ? 0.42 : 0);
        const radius = index === 0 ? 0 : 33 + (index % 2) * 22;
        positions.push({ x: player.x + Math.cos(angle) * radius, y: player.y + Math.sin(angle) * radius });
      }
      this.callbacks.spawnRoots(positions, BOSS_BALANCE.rootDamage, BOSS_BALANCE.rootWindupMs);
      this.attackApplied = true;
    }
  }

  private updateAttack(now: number, player: PlayerActor): void {
    const duration = this.currentAttack === "charge" ? 520 : 120;
    if (!this.attackApplied) {
      const range = this.currentAttack === "sweep" ? 44 : 26;
      if (distanceSquared(this, player) <= range * range) {
        const damage = this.currentAttack === "charge" ? BOSS_BALANCE.chargeDamage : BOSS_BALANCE.sweepDamage;
        this.callbacks.hitPlayer(damage, { x: this.x, y: this.y });
        this.attackApplied = true;
      }
    }
    if (now - this.stateStartedAt < duration) return;
    this.setVelocity(0, 0);
    this.enterState("recover", now);
  }

  private enterState(state: BossState, now: number): void {
    this.state = state;
    this.stateStartedAt = now;
  }

  private die(): void {
    this.enterState("dead", this.scene.time.now);
    this.setVelocity(0, 0);
    this.warning.destroy();
    this.telegraph.destroy();
    this.disableBody(true, false);
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      angle: 12,
      scaleX: 4.2,
      scaleY: 0.45,
      duration: 650,
      ease: "Steps",
      onComplete: () => {
        this.callbacks.onDefeated();
        this.destroy();
      },
    });
  }

  override destroy(fromScene?: boolean): void {
    if (this.warning.active) this.warning.destroy();
    if (this.telegraph.active) this.telegraph.destroy();
    super.destroy(fromScene);
  }
}
