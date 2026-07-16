import Phaser from "phaser";
import { distanceSquared, normalized } from "../combat/math";
import { ENEMY_SPECS, type EnemySpec } from "../data/balance";
import type { EncounterId, EnemyKind, EnemyState, Vec2 } from "../types";
import type { PlayerActor } from "./PlayerActor";

export interface EnemyCallbacks {
  claimAttackToken: (enemy: EnemyActor) => boolean;
  releaseAttackToken: (enemy: EnemyActor) => void;
  hitPlayer: (damage: number, source: Vec2) => void;
  spawnProjectile: (enemy: EnemyActor, direction: Vec2, damage: number) => void;
  onDefeated: (enemy: EnemyActor) => void;
  hasLineOfSight: (fromX: number, fromY: number, toX: number, toY: number) => boolean;
}

export class EnemyActor extends Phaser.Physics.Arcade.Sprite {
  readonly kind: EnemyKind;
  readonly encounterId: EncounterId;
  readonly spec: EnemySpec;
  hp: number;
  state: EnemyState = "idle";

  private readonly callbacks: EnemyCallbacks;
  private readonly warning: Phaser.GameObjects.Text;
  private readonly telegraph: Phaser.GameObjects.Arc;
  private readonly healthBar: Phaser.GameObjects.Graphics;
  private stateStartedAt = 0;
  private nextAttackAt = 0;
  private lostSightAt = 0;
  private attackApplied = false;
  private holdsAttackToken = false;
  private lockedDirection: Vec2 = { x: 1, y: 0 };
  private lastSampleAt = 0;
  private lastSamplePosition: Vec2;
  private evadeUntil = 0;
  private evadeDirection: Vec2 = { x: 0, y: 0 };

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    kind: EnemyKind,
    encounterId: EncounterId,
    callbacks: EnemyCallbacks,
  ) {
    const spec = ENEMY_SPECS[kind];
    super(scene, x, y, "tiny", spec.frame);
    this.kind = kind;
    this.encounterId = encounterId;
    this.spec = spec;
    this.hp = spec.hp;
    this.callbacks = callbacks;
    this.lastSamplePosition = { x, y };

    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setScale(spec.scale);
    this.setDepth(18);
    this.setSize(11, 10);
    this.setOffset(2.5, 5);
    this.setCollideWorldBounds(true);

    this.warning = scene.add
      .text(x, y - 25, "!", {
        color: "#fff3bf",
        fontFamily: "monospace",
        fontSize: "13px",
        fontStyle: "bold",
        stroke: "#3c2130",
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(33)
      .setVisible(false);
    this.telegraph = scene.add
      .circle(x, y, kind === "ram" ? 18 : 14, 0xf3b65b, 0)
      .setStrokeStyle(2, 0xf3b65b, 0.95)
      .setDepth(11)
      .setVisible(false);
    this.healthBar = scene.add.graphics().setDepth(32).setVisible(false);
  }

  updateAI(now: number, player: PlayerActor): void {
    if (!this.active || this.state === "dead") return;
    this.syncIndicators(now);

    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const distance = Math.hypot(dx, dy);
    const canSee = this.callbacks.hasLineOfSight(this.x, this.y, player.x, player.y);

    if (this.state === "idle") {
      this.setVelocity(0, 0);
      if (distance <= this.spec.perception && canSee) this.enterState("chase", now);
      return;
    }

    if (this.state === "windup") {
      this.updateWindup(now, player);
      return;
    }

    if (this.state === "attack") {
      this.updateAttack(now, player);
      return;
    }

    if (this.state === "recover" || this.state === "stagger") {
      this.setVelocity(0, 0);
      const duration = this.state === "stagger" ? 120 : this.spec.recoveryMs;
      if (now - this.stateStartedAt >= duration) {
        if (this.state === "recover") this.releaseToken();
        this.enterState("chase", now);
      }
      return;
    }

    if (!canSee) {
      if (this.lostSightAt === 0) this.lostSightAt = now;
      if (now - this.lostSightAt > 1200) {
        this.releaseToken();
        this.enterState("idle", now);
        return;
      }
    } else {
      this.lostSightAt = 0;
    }

    if (canSee && now >= this.nextAttackAt && this.inAttackPosition(distance)) {
      this.beginWindup(now, { x: dx, y: dy });
      return;
    }

    this.updatePositioning(now, dx, dy, distance);
    this.updateAntiStuck(now);
  }

  takeDamage(amount: number, knockback: Vec2): boolean {
    if (!this.active || this.state === "dead") return false;
    this.hp = Math.max(0, this.hp - Math.max(1, Math.round(amount)));
    this.healthBar.setVisible(true);
    this.setTintFill(0xffffff);
    this.scene.time.delayedCall(75, () => {
      if (this.active && this.state !== "windup") this.clearTint();
    });

    if (this.hp <= 0) {
      this.die();
      return true;
    }

    if (this.state !== "windup" && this.state !== "attack") {
      this.setVelocity(knockback.x * 80, knockback.y * 80);
      this.enterState("stagger", this.scene.time.now);
    }
    return false;
  }

  private inAttackPosition(distance: number): boolean {
    if (this.kind === "wisp") return distance <= this.spec.attackRange && distance >= 54;
    if (this.kind === "ram") return distance <= this.spec.attackRange && distance >= 34;
    return distance <= this.spec.attackRange + 3;
  }

  private beginWindup(now: number, toPlayer: Vec2): void {
    if (!this.callbacks.claimAttackToken(this)) return;
    this.holdsAttackToken = true;
    this.lockedDirection = normalized(toPlayer);
    this.attackApplied = false;
    this.enterState("windup", now);
    this.setVelocity(0, 0);
    this.setTint(0xf3b65b);
    this.warning.setText(this.kind === "ram" ? "↠" : this.kind === "wisp" ? "◆" : "!");
    this.warning.setVisible(true);
    this.telegraph.setRadius(this.kind === "ram" ? 18 : this.kind === "wisp" ? 12 : 15);
    this.telegraph.setVisible(true);
  }

  private updateWindup(now: number, player: PlayerActor): void {
    this.setVelocity(0, 0);
    const progress = Phaser.Math.Clamp((now - this.stateStartedAt) / this.spec.windupMs, 0, 1);
    const pulse = 1 + Math.sin(progress * Math.PI * 5) * 0.14;
    this.warning.setScale(pulse);
    this.telegraph.setScale(0.75 + progress * 0.45);

    if (progress < 0.65) {
      this.lockedDirection = normalized({ x: player.x - this.x, y: player.y - this.y }, this.lockedDirection);
    }
    if (progress < 1) return;

    this.warning.setVisible(false);
    this.telegraph.setVisible(false);
    this.clearTint();
    this.enterState("attack", now);
    if (this.kind === "wisp") {
      this.callbacks.spawnProjectile(this, this.lockedDirection, this.spec.damage);
      this.attackApplied = true;
    } else if (this.kind === "ram") {
      this.setVelocity(this.lockedDirection.x * 168, this.lockedDirection.y * 168);
    }
  }

  private updateAttack(now: number, player: PlayerActor): void {
    if (this.kind !== "ram") this.setVelocity(0, 0);
    if (!this.attackApplied && distanceSquared(this, player) <= (this.kind === "ram" ? 23 * 23 : 31 * 31)) {
      this.callbacks.hitPlayer(this.spec.damage, { x: this.x, y: this.y });
      this.attackApplied = true;
    }
    if (now - this.stateStartedAt < this.spec.activeMs) return;
    this.setVelocity(0, 0);
    this.nextAttackAt = now + Math.max(0, this.spec.cooldownMs - this.spec.recoveryMs);
    this.enterState("recover", now);
  }

  private updatePositioning(now: number, dx: number, dy: number, distance: number): void {
    if (now < this.evadeUntil) {
      this.setVelocity(this.evadeDirection.x * this.spec.speed, this.evadeDirection.y * this.spec.speed);
      return;
    }

    const direction = normalized({ x: dx, y: dy });
    let multiplier = 1;
    if (this.kind === "wisp") {
      if (distance < this.spec.preferredDistance * 0.72) multiplier = -1;
      else if (distance < this.spec.preferredDistance * 1.08) multiplier = 0;
    } else if (distance <= this.spec.preferredDistance) {
      multiplier = 0;
    }

    this.setVelocity(direction.x * this.spec.speed * multiplier, direction.y * this.spec.speed * multiplier);
    this.setFlipX(direction.x < -0.1);
  }

  private updateAntiStuck(now: number): void {
    if (now - this.lastSampleAt < 260) return;
    const moved = Math.hypot(this.x - this.lastSamplePosition.x, this.y - this.lastSamplePosition.y);
    const body = this.body as Phaser.Physics.Arcade.Body;
    if (body.speed > 12 && moved < 1.2) {
      const direction = normalized({ x: body.velocity.x, y: body.velocity.y });
      const sign = (Math.floor(this.x + this.y) & 1) === 0 ? 1 : -1;
      this.evadeDirection = { x: -direction.y * sign, y: direction.x * sign };
      this.evadeUntil = now + 430;
    }
    this.lastSamplePosition = { x: this.x, y: this.y };
    this.lastSampleAt = now;
  }

  private enterState(state: EnemyState, now: number): void {
    this.state = state;
    this.stateStartedAt = now;
  }

  private syncIndicators(now: number): void {
    this.warning.setPosition(this.x, this.y - 23 - Math.sin(now * 0.012) * 2);
    this.telegraph.setPosition(this.x, this.y);
    if (!this.healthBar.visible) return;
    const width = 25;
    const ratio = Phaser.Math.Clamp(this.hp / this.spec.hp, 0, 1);
    this.healthBar.clear();
    this.healthBar.fillStyle(0x15121c, 0.95).fillRect(this.x - width / 2, this.y - 19, width, 4);
    this.healthBar.fillStyle(0xdf5b67, 1).fillRect(this.x - width / 2 + 1, this.y - 18, (width - 2) * ratio, 2);
  }

  private releaseToken(): void {
    if (!this.holdsAttackToken) return;
    this.holdsAttackToken = false;
    this.callbacks.releaseAttackToken(this);
  }

  private die(): void {
    this.enterState("dead", this.scene.time.now);
    this.releaseToken();
    this.setVelocity(0, 0);
    this.warning.destroy();
    this.telegraph.destroy();
    this.healthBar.destroy();
    this.disableBody(true, false);
    this.setTintFill(0xffffff);
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      scaleX: this.scaleX * 1.35,
      scaleY: this.scaleY * 0.35,
      duration: 230,
      ease: "Steps",
      onComplete: () => {
        this.callbacks.onDefeated(this);
        this.destroy();
      },
    });
  }

  override destroy(fromScene?: boolean): void {
    this.releaseToken();
    if (this.warning.active) this.warning.destroy();
    if (this.telegraph.active) this.telegraph.destroy();
    if (this.healthBar.active) this.healthBar.destroy();
    super.destroy(fromScene);
  }
}
