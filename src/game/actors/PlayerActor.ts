import Phaser from "phaser";
import { comboDamage, normalized } from "../combat/math";
import { PLAYER_BALANCE } from "../data/balance";
import type { Vec2 } from "../types";
import type { Blessing } from "../save/schema";

export interface PlayerAttack {
  comboIndex: number;
  damage: number;
  direction: Vec2;
}

export class PlayerActor extends Phaser.Physics.Arcade.Sprite {
  hp: number = PLAYER_BALANCE.maxHp;
  maxHp: number = PLAYER_BALANCE.maxHp;
  readonly facing = new Phaser.Math.Vector2(1, 0);

  private blessing: Blessing = null;
  private dashUntil = 0;
  private nextDashAt = 0;
  private invulnerableUntil = 0;
  private nextAttackAt = 0;
  private lastAttackAt = -Infinity;
  private comboIndex = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, "tiny", 98);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setScale(2);
    this.setDepth(20);
    this.setCollideWorldBounds(true);
    this.setSize(11, 11);
    this.setOffset(2.5, 4);
  }

  configureBlessing(blessing: Blessing): void {
    this.blessing = blessing;
    this.maxHp = blessing === "heart" ? PLAYER_BALANCE.maxHp + 20 : PLAYER_BALANCE.maxHp;
    this.hp = this.maxHp;
  }

  updateMovement(now: number, move: Vec2): void {
    if (!this.active) return;
    if (now < this.dashUntil) return;

    const magnitude = Math.hypot(move.x, move.y);
    if (magnitude < 0.05) {
      this.setVelocity(0, 0);
      this.setAngle(0);
      return;
    }

    const direction = normalized(move);
    this.facing.set(direction.x, direction.y);
    this.setVelocity(direction.x * PLAYER_BALANCE.speed, direction.y * PLAYER_BALANCE.speed);
    this.setFlipX(direction.x < -0.12);
    if (Math.abs(direction.y) > 0.1) this.setAngle(Math.sin(now * 0.02) * 1.5);
  }

  tryDash(now: number, move: Vec2): boolean {
    if (now < this.nextDashAt || !this.active) return false;
    const direction = normalized(move, { x: this.facing.x, y: this.facing.y });
    this.facing.set(direction.x, direction.y);
    this.dashUntil = now + PLAYER_BALANCE.dashDurationMs;
    const cooldown = this.blessing === "wind" ? 850 : PLAYER_BALANCE.dashCooldownMs;
    this.nextDashAt = now + cooldown;
    this.invulnerableUntil = Math.max(this.invulnerableUntil, now + PLAYER_BALANCE.dashInvulnerabilityMs);
    this.setVelocity(direction.x * PLAYER_BALANCE.dashSpeed, direction.y * PLAYER_BALANCE.dashSpeed);
    this.setAlpha(0.62);
    this.scene.time.delayedCall(PLAYER_BALANCE.dashDurationMs, () => {
      if (this.active) this.setAlpha(1);
    });
    return true;
  }

  tryAttack(now: number): PlayerAttack | null {
    if (now < this.nextAttackAt || now < this.dashUntil || !this.active) return null;
    if (now - this.lastAttackAt > PLAYER_BALANCE.comboWindowMs) this.comboIndex = 0;
    else this.comboIndex = (this.comboIndex + 1) % PLAYER_BALANCE.comboDamage.length;
    this.lastAttackAt = now;
    this.nextAttackAt = now + PLAYER_BALANCE.attackCooldownMs;
    return {
      comboIndex: this.comboIndex,
      damage: comboDamage(this.comboIndex, this.blessing === "blade"),
      direction: { x: this.facing.x, y: this.facing.y },
    };
  }

  takeDamage(amount: number, now: number): number {
    if (now < this.invulnerableUntil || !this.active) return 0;
    const applied = Math.max(0, Math.round(amount));
    this.hp = Math.max(0, this.hp - applied);
    this.invulnerableUntil = now + PLAYER_BALANCE.hurtInvulnerabilityMs;
    this.setTintFill(0xffffff);
    this.scene.time.delayedCall(80, () => {
      if (this.active) this.clearTint();
    });
    return applied;
  }

  healFull(): void {
    this.hp = this.maxHp;
  }

  isInvulnerable(now: number): boolean {
    return now < this.invulnerableUntil;
  }

  getDashRatio(now: number): number {
    if (now >= this.nextDashAt) return 1;
    const cooldown = this.blessing === "wind" ? 850 : PLAYER_BALANCE.dashCooldownMs;
    return Phaser.Math.Clamp(1 - (this.nextDashAt - now) / cooldown, 0, 1);
  }

  getBlessing(): Blessing {
    return this.blessing;
  }

  setCheckpointPosition(position: Vec2): void {
    this.setPosition(position.x, position.y);
    this.setVelocity(0, 0);
    this.healFull();
    this.invulnerableUntil = this.scene.time.now + 700;
  }
}
