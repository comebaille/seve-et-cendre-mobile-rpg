import "./styles.css";
import { createGame } from "./game/createGame";
import { GameScene } from "./game/scenes/GameScene";
import SaveManager from "./game/save/SaveManager";
import InputController from "./input/InputController";
import UiController from "./ui/UiController";

const saves = new SaveManager(undefined, "seve-et-cendre");
const input = new InputController();

let scene!: GameScene;
const ui = new UiController(
  {
    onNewGame: () => scene.startNewGame(),
    onContinue: () => scene.continueGame(),
    onPause: () => scene.pauseSession(),
    onResume: () => scene.resumeSession(),
    onQuit: () => scene.quitToTitle(),
    onBlessing: (blessing) => scene.chooseBlessing(blessing),
    onEndingRestart: () => scene.restartFromEnding(),
    onEndingTitle: () => scene.titleFromEnding(),
    onDialogueAdvance: () => scene.advanceDialogue(),
    onSettingsChange: (settings) => {
      saves.saveSettings(settings);
      scene.applySettings();
    },
  },
  saves.loadSettings(),
);

scene = new GameScene(ui, input, saves);
const game = createGame(scene);

if (import.meta.env.DEV) {
  Object.defineProperty(window, "__SEVE_DEBUG__", {
    configurable: true,
    get: () => scene.debugSnapshot(),
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    scene.persistNow();
  }
});

window.addEventListener("pagehide", () => scene.persistNow());

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch((error: unknown) => {
      console.warn("Service worker registration failed", error);
    });
  });
} else if (import.meta.env.DEV && "serviceWorker" in navigator) {
  void navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => void registration.unregister());
  });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    input.destroy();
    ui.destroy();
    game.destroy(true);
  });
}
