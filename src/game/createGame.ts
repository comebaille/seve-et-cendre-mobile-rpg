import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "./data/balance";
import type { GameScene } from "./scenes/GameScene";

export function createGame(scene: GameScene): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game-canvas",
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: "#100e1a",
    pixelArt: true,
    antialias: false,
    roundPixels: true,
    powerPreference: "high-performance",
    render: {
      antialias: false,
      pixelArt: true,
      roundPixels: true,
    },
    fps: {
      target: 60,
      min: 30,
      smoothStep: true,
    },
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
    },
    physics: {
      default: "arcade",
      arcade: {
        gravity: { x: 0, y: 0 },
        debug: false,
        fps: 60,
      },
    },
    scene: [scene],
  });
}
