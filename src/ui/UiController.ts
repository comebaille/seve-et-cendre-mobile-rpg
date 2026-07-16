import type { PlayerSnapshot, SessionStats } from "../game/types";
import {
  DEFAULT_SETTINGS,
  type Blessing,
  type Settings,
} from "../game/save/schema";

export type BlessingChoice = Exclude<Blessing, null>;

export interface UiCallbacks {
  readonly onNewGame?: () => void;
  readonly onContinue?: () => void;
  readonly onPause?: () => void;
  readonly onResume?: () => void;
  readonly onQuit?: () => void;
  readonly onBlessing?: (blessing: BlessingChoice) => void;
  readonly onEndingRestart?: () => void;
  readonly onEndingTitle?: () => void;
  readonly onDialogueAdvance?: () => void;
  readonly onSettingsChange?: (settings: Settings) => void;
}

export interface InstallPromptChoice {
  readonly outcome: "accepted" | "dismissed";
  readonly platform: string;
}

/** Chromium's install event is intentionally absent from the standard DOM lib. */
export interface InstallPromptEvent extends Event {
  readonly userChoice: Promise<InstallPromptChoice>;
  prompt(): Promise<void>;
}

const requireElement = <T extends HTMLElement>(root: ParentNode, id: string): T => {
  const element = root.querySelector<HTMLElement>(`#${id}`);
  if (element === null) {
    throw new Error(`UiController requires #${id}`);
  }

  return element as T;
};

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum));

const ratio = (value: number, maximum: number): number =>
  maximum > 0 ? clamp(value / maximum, 0, 1) : 0;

const nonNegativeInteger = (value: number): number =>
  Math.max(0, Math.round(Number.isFinite(value) ? value : 0));

const isBlessingChoice = (value: string | undefined): value is BlessingChoice =>
  value === "heart" || value === "blade" || value === "wind";

const isInstallPromptEvent = (event: Event): event is InstallPromptEvent => {
  const candidate = event as Partial<InstallPromptEvent>;
  const choice = candidate.userChoice as Partial<Promise<InstallPromptChoice>> | undefined;
  return typeof candidate.prompt === "function" && typeof choice?.then === "function";
};

/** Owns every HTML overlay; Phaser scenes never need to reach into the DOM. */
export class UiController {
  private readonly callbacks: UiCallbacks;
  private readonly eventSource: Window;
  private readonly gameShell: HTMLElement;
  private readonly titleScreen: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly touchControls: HTMLElement;
  private readonly dialoguePanel: HTMLElement;
  private readonly blessingScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly endingScreen: HTMLElement;
  private readonly toastElement: HTMLElement;

  private readonly newGameButton: HTMLButtonElement;
  private readonly continueButton: HTMLButtonElement;
  private readonly installButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly quitButton: HTMLButtonElement;
  private readonly endingRestartButton: HTMLButtonElement;
  private readonly endingTitleButton: HTMLButtonElement;
  private readonly blessingButtons: readonly HTMLButtonElement[];

  private readonly healthLabel: HTMLElement;
  private readonly healthBar: HTMLElement;
  private readonly dashBar: HTMLElement;
  private readonly questTitle: HTMLElement;
  private readonly questDetail: HTMLElement;
  private readonly sigilCounter: HTMLElement;
  private readonly bossCard: HTMLElement;
  private readonly bossHealthLabel: HTMLElement;
  private readonly bossHealthBar: HTMLElement;
  private readonly dialoguePortrait: HTMLImageElement;
  private readonly dialogueSpeaker: HTMLElement;
  private readonly dialogueText: HTMLElement;
  private readonly endingStats: HTMLElement;

  private readonly vibrationToggle: HTMLInputElement;
  private readonly motionToggle: HTMLInputElement;
  private readonly handednessToggle: HTMLInputElement;

  private currentSettings: Settings = { ...DEFAULT_SETTINGS };
  private installPrompt: InstallPromptEvent | null = null;
  private toastTimer: number | null = null;
  private destroyed = false;

  constructor(
    callbacks: UiCallbacks = {},
    initialSettings: Settings = DEFAULT_SETTINGS,
    root: ParentNode = document,
    eventSource: Window = window,
  ) {
    this.callbacks = callbacks;
    this.eventSource = eventSource;
    this.gameShell = requireElement(root, "game-shell");
    this.titleScreen = requireElement(root, "title-screen");
    this.hud = requireElement(root, "hud");
    this.touchControls = requireElement(root, "touch-controls");
    this.dialoguePanel = requireElement(root, "dialogue-panel");
    this.blessingScreen = requireElement(root, "blessing-screen");
    this.pauseScreen = requireElement(root, "pause-screen");
    this.endingScreen = requireElement(root, "ending-screen");
    this.toastElement = requireElement(root, "toast");

    this.newGameButton = requireElement(root, "new-game-button");
    this.continueButton = requireElement(root, "continue-button");
    this.installButton = requireElement(root, "install-button");
    this.pauseButton = requireElement(root, "pause-button");
    this.resumeButton = requireElement(root, "resume-button");
    this.quitButton = requireElement(root, "quit-button");
    this.endingRestartButton = requireElement(root, "ending-restart-button");
    this.endingTitleButton = requireElement(root, "ending-title-button");
    this.blessingButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-blessing]")];
    if (this.blessingButtons.length === 0) {
      throw new Error("UiController requires at least one [data-blessing] button");
    }

    this.healthLabel = requireElement(root, "health-label");
    this.healthBar = requireElement(root, "health-bar");
    this.dashBar = requireElement(root, "dash-bar");
    this.questTitle = requireElement(root, "quest-title");
    this.questDetail = requireElement(root, "quest-detail");
    this.sigilCounter = requireElement(root, "sigil-counter");
    this.bossCard = requireElement(root, "boss-card");
    this.bossHealthLabel = requireElement(root, "boss-health-label");
    this.bossHealthBar = requireElement(root, "boss-health-bar");
    this.dialoguePortrait = requireElement(root, "dialogue-portrait");
    this.dialogueSpeaker = requireElement(root, "dialogue-speaker");
    this.dialogueText = requireElement(root, "dialogue-text");
    this.endingStats = requireElement(root, "ending-stats");

    this.vibrationToggle = requireElement(root, "vibration-toggle");
    this.motionToggle = requireElement(root, "motion-toggle");
    this.handednessToggle = requireElement(root, "handedness-toggle");

    this.newGameButton.addEventListener("click", this.handleNewGame);
    this.continueButton.addEventListener("click", this.handleContinue);
    this.installButton.addEventListener("click", this.handleInstallClick);
    this.pauseButton.addEventListener("click", this.handlePause);
    this.resumeButton.addEventListener("click", this.handleResume);
    this.quitButton.addEventListener("click", this.handleQuit);
    this.endingRestartButton.addEventListener("click", this.handleEndingRestart);
    this.endingTitleButton.addEventListener("click", this.handleEndingTitle);
    this.dialoguePanel.addEventListener("click", this.handleDialogueAdvance);
    this.dialoguePanel.addEventListener("keydown", this.handleDialogueKeyDown);
    this.blessingScreen.addEventListener("click", this.handleBlessingClick);
    this.vibrationToggle.addEventListener("change", this.handleSettingsChange);
    this.motionToggle.addEventListener("change", this.handleSettingsChange);
    this.handednessToggle.addEventListener("change", this.handleSettingsChange);
    this.eventSource.addEventListener("beforeinstallprompt", this.handleBeforeInstallPrompt);
    this.eventSource.addEventListener("appinstalled", this.handleAppInstalled);

    this.dialoguePanel.tabIndex = 0;
    this.dialoguePanel.setAttribute("role", "button");
    this.setSettings(initialSettings);
    this.refreshInstallButton();
  }

  get settings(): Settings {
    return { ...this.currentSettings };
  }

  showTitle(canContinue?: boolean): void {
    if (canContinue !== undefined) {
      this.setContinueAvailable(canContinue);
    }

    this.gameShell.classList.remove("is-playing");
    this.setVisible(this.titleScreen, true);
    this.setVisible(this.hud, false);
    this.setVisible(this.touchControls, false);
    this.setVisible(this.dialoguePanel, false);
    this.setVisible(this.blessingScreen, false);
    this.setVisible(this.pauseScreen, false);
    this.setVisible(this.endingScreen, false);
    this.hideBoss();
    this.focusSoon(this.continueButton.hidden ? this.newGameButton : this.continueButton);
  }

  showGameplay(): void {
    this.gameShell.classList.add("is-playing");
    this.setVisible(this.titleScreen, false);
    this.setVisible(this.hud, true);
    this.setVisible(this.touchControls, true);
    this.setVisible(this.dialoguePanel, false);
    this.setVisible(this.blessingScreen, false);
    this.setVisible(this.pauseScreen, false);
    this.setVisible(this.endingScreen, false);
  }

  setContinueAvailable(available: boolean): void {
    this.continueButton.hidden = !available;
  }

  updateHud(snapshot: PlayerSnapshot): void {
    const maximumHealth = nonNegativeInteger(snapshot.maxHp);
    const health = Math.round(clamp(snapshot.hp, 0, maximumHealth));
    const sigils = Math.round(clamp(snapshot.sigils, 0, 3));

    this.healthLabel.textContent = `${health} / ${maximumHealth}`;
    this.healthBar.style.transform = `scaleX(${ratio(health, maximumHealth)})`;
    this.dashBar.style.transform = `scaleX(${clamp(snapshot.dashRatio, 0, 1)})`;
    this.questTitle.textContent = snapshot.questTitle;
    this.questDetail.textContent = snapshot.questDetail;
    this.sigilCounter.textContent = `${"◆ ".repeat(sigils)}${"◇ ".repeat(3 - sigils)}`.trim();
    this.sigilCounter.setAttribute("aria-label", `${sigils} Braise${sigils > 1 ? "s" : ""} sur 3`);
  }

  showBoss(hp: number, maxHp: number): void {
    const maximumHealth = nonNegativeInteger(maxHp);
    const health = Math.round(clamp(hp, 0, maximumHealth));
    this.bossHealthLabel.textContent = `${health} / ${maximumHealth}`;
    this.bossHealthBar.style.transform = `scaleX(${ratio(health, maximumHealth)})`;
    this.bossCard.hidden = false;
  }

  hideBoss(): void {
    this.bossCard.hidden = true;
  }

  showDialogue(speaker: string, text: string, portraitPath?: string): void {
    this.dialogueSpeaker.textContent = speaker;
    this.dialogueText.textContent = text;
    if (portraitPath !== undefined) {
      this.dialoguePortrait.src = portraitPath;
    }
    this.dialoguePortrait.alt = speaker.length > 0 ? `Portrait de ${speaker}` : "";
    this.setVisible(this.dialoguePanel, true);
  }

  hideDialogue(): void {
    this.setVisible(this.dialoguePanel, false);
  }

  showBlessings(): void {
    this.hideDialogue();
    this.setVisible(this.blessingScreen, true);
    this.focusSoon(this.blessingButtons[0]);
  }

  hideBlessings(): void {
    this.setVisible(this.blessingScreen, false);
  }

  showPause(paused = true): void {
    this.setVisible(this.pauseScreen, paused);
    if (paused) {
      this.hideDialogue();
      this.focusSoon(this.resumeButton);
    }
  }

  showEnding(stats: SessionStats | string): void {
    this.gameShell.classList.remove("is-playing");
    this.setVisible(this.titleScreen, false);
    this.setVisible(this.hud, false);
    this.setVisible(this.touchControls, false);
    this.setVisible(this.dialoguePanel, false);
    this.setVisible(this.blessingScreen, false);
    this.setVisible(this.pauseScreen, false);
    this.setVisible(this.endingScreen, true);
    this.hideBoss();
    this.endingStats.textContent =
      typeof stats === "string" ? stats : this.formatSessionStats(stats);
    this.focusSoon(this.endingRestartButton);
  }

  toast(message: string, durationMs = 1_800): void {
    if (this.toastTimer !== null) {
      this.eventSource.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    const visible = message.trim().length > 0;
    this.toastElement.textContent = message;
    this.toastElement.hidden = !visible;
    if (visible && durationMs > 0) {
      this.toastTimer = this.eventSource.setTimeout(() => {
        this.toastElement.hidden = true;
        this.toastTimer = null;
      }, durationMs);
    }
  }

  setSettings(settings: Settings, notify = false): void {
    this.currentSettings = { ...settings };
    this.vibrationToggle.checked = settings.vibrations;
    this.motionToggle.checked = settings.reducedMotion;
    this.handednessToggle.checked = settings.handedness === "left";
    this.gameShell.classList.toggle("reduced-motion", settings.reducedMotion);
    this.gameShell.classList.toggle("left-handed", settings.handedness === "left");

    if (notify) {
      this.callbacks.onSettingsChange?.({ ...this.currentSettings });
    }
  }

  vibrate(pattern: number | readonly number[]): boolean {
    if (!this.currentSettings.vibrations || typeof this.eventSource.navigator.vibrate !== "function") {
      return false;
    }

    return this.eventSource.navigator.vibrate(
      typeof pattern === "number" ? pattern : [...pattern],
    );
  }

  setInstallPrompt(prompt: InstallPromptEvent | null): void {
    this.installPrompt = prompt;
    this.refreshInstallButton();
  }

  async promptInstall(): Promise<InstallPromptChoice | null> {
    const prompt = this.installPrompt;
    if (prompt === null) {
      return null;
    }

    this.installButton.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") {
        this.toast("Installation lancée.");
      }
      return choice;
    } catch {
      this.toast("Installation indisponible pour le moment.");
      return null;
    } finally {
      this.installPrompt = null;
      this.installButton.disabled = false;
      this.refreshInstallButton();
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    if (this.toastTimer !== null) {
      this.eventSource.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    this.newGameButton.removeEventListener("click", this.handleNewGame);
    this.continueButton.removeEventListener("click", this.handleContinue);
    this.installButton.removeEventListener("click", this.handleInstallClick);
    this.pauseButton.removeEventListener("click", this.handlePause);
    this.resumeButton.removeEventListener("click", this.handleResume);
    this.quitButton.removeEventListener("click", this.handleQuit);
    this.endingRestartButton.removeEventListener("click", this.handleEndingRestart);
    this.endingTitleButton.removeEventListener("click", this.handleEndingTitle);
    this.dialoguePanel.removeEventListener("click", this.handleDialogueAdvance);
    this.dialoguePanel.removeEventListener("keydown", this.handleDialogueKeyDown);
    this.blessingScreen.removeEventListener("click", this.handleBlessingClick);
    this.vibrationToggle.removeEventListener("change", this.handleSettingsChange);
    this.motionToggle.removeEventListener("change", this.handleSettingsChange);
    this.handednessToggle.removeEventListener("change", this.handleSettingsChange);
    this.eventSource.removeEventListener("beforeinstallprompt", this.handleBeforeInstallPrompt);
    this.eventSource.removeEventListener("appinstalled", this.handleAppInstalled);
  }

  private readonly handleNewGame = (): void => {
    this.callbacks.onNewGame?.();
  };

  private readonly handleContinue = (): void => {
    this.callbacks.onContinue?.();
  };

  private readonly handleInstallClick = (): void => {
    void this.promptInstall();
  };

  private readonly handlePause = (): void => {
    this.showPause(true);
    this.callbacks.onPause?.();
  };

  private readonly handleResume = (): void => {
    this.showPause(false);
    this.callbacks.onResume?.();
  };

  private readonly handleQuit = (): void => {
    this.callbacks.onQuit?.();
  };

  private readonly handleEndingRestart = (): void => {
    this.callbacks.onEndingRestart?.();
  };

  private readonly handleEndingTitle = (): void => {
    this.callbacks.onEndingTitle?.();
  };

  private readonly handleDialogueAdvance = (): void => {
    this.callbacks.onDialogueAdvance?.();
  };

  private readonly handleDialogueKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== "Enter" && event.code !== "Space") {
      return;
    }

    event.preventDefault();
    this.callbacks.onDialogueAdvance?.();
  };

  private readonly handleBlessingClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest<HTMLButtonElement>("[data-blessing]");
    if (button === null || !this.blessingScreen.contains(button)) {
      return;
    }

    const blessing = button.dataset.blessing;
    if (!isBlessingChoice(blessing)) {
      return;
    }

    this.hideBlessings();
    this.callbacks.onBlessing?.(blessing);
  };

  private readonly handleSettingsChange = (): void => {
    this.setSettings(
      {
        vibrations: this.vibrationToggle.checked,
        reducedMotion: this.motionToggle.checked,
        handedness: this.handednessToggle.checked ? "left" : "right",
      },
      true,
    );
  };

  private readonly handleBeforeInstallPrompt = (event: Event): void => {
    if (!isInstallPromptEvent(event)) {
      return;
    }

    event.preventDefault();
    this.setInstallPrompt(event);
  };

  private readonly handleAppInstalled = (): void => {
    this.installPrompt = null;
    this.refreshInstallButton();
    this.toast("Sève & Cendre est installé.");
  };

  private refreshInstallButton(): void {
    const navigatorWithStandalone = this.eventSource.navigator as Navigator & {
      readonly standalone?: boolean;
    };
    const standalone =
      navigatorWithStandalone.standalone === true ||
      this.eventSource.matchMedia("(display-mode: standalone)").matches;
    this.installButton.hidden = standalone || this.installPrompt === null;
  }

  private formatSessionStats(stats: SessionStats): string {
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - stats.startedAt) / 1_000));
    const minutes = Math.floor(elapsedSeconds / 60);
    const seconds = elapsedSeconds % 60;
    return [
      `Temps ${minutes}:${seconds.toString().padStart(2, "0")}`,
      `${stats.defeatedEnemies} ennemis vaincus`,
      `${stats.damageTaken} dégâts subis`,
      `${stats.deaths} chute${stats.deaths > 1 ? "s" : ""}`,
    ].join(" · ");
  }

  private setVisible(element: HTMLElement, visible: boolean): void {
    element.hidden = !visible;
    element.classList.toggle("screen--visible", visible && element.classList.contains("screen"));
  }

  private focusSoon(element: HTMLElement | undefined): void {
    if (element === undefined) {
      return;
    }

    this.eventSource.requestAnimationFrame(() => {
      if (!this.destroyed && !element.hidden && element.isConnected) {
        element.focus({ preventScroll: true });
      }
    });
  }
}

export default UiController;
