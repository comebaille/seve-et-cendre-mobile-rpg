import type { Vec2 } from "../game/types";

export const JOYSTICK_DEADZONE = 0.16;

export type InputAction = "attack" | "dash" | "interact";

/** A frame-safe copy of the player's current intentions. */
export interface InputSnapshot {
  readonly movement: Vec2;
  readonly attack: boolean;
  readonly dash: boolean;
  readonly interact: boolean;
}

interface ActionBinding {
  readonly action: InputAction;
  readonly element: HTMLButtonElement;
}

interface ActiveActionPointer extends ActionBinding {
  readonly pointerId: number;
}

const CONTROLLED_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyJ",
  "KeyK",
  "KeyE",
]);

const ACTION_BY_CODE: Readonly<Partial<Record<string, InputAction>>> = Object.freeze({
  KeyJ: "attack",
  KeyK: "dash",
  KeyE: "interact",
});

const requireElement = <T extends HTMLElement>(root: ParentNode, id: string): T => {
  const element = root.querySelector<HTMLElement>(`#${id}`);
  if (element === null) {
    throw new Error(`InputController requires #${id}`);
  }

  return element as T;
};

const isPrimaryButton = (event: PointerEvent): boolean =>
  event.pointerType !== "mouse" || event.button === 0;

const clampUnitVector = (x: number, y: number): Vec2 => {
  const length = Math.hypot(x, y);
  if (length <= 1 || length === 0) {
    return { x, y };
  }

  return { x: x / length, y: y / length };
};

const applyRadialDeadzone = (vector: Vec2): Vec2 => {
  const length = Math.hypot(vector.x, vector.y);
  if (length <= JOYSTICK_DEADZONE) {
    return { x: 0, y: 0 };
  }

  const directionX = vector.x / length;
  const directionY = vector.y / length;
  const magnitude = Math.min(1, (length - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE));
  return { x: directionX * magnitude, y: directionY * magnitude };
};

/**
 * Converts Pointer Events and development keyboard controls into gameplay
 * intentions. Movement is continuous; actions remain pending until consumed.
 */
export class InputController {
  private readonly joystickZone: HTMLElement;
  private readonly joystickBase: HTMLElement;
  private readonly joystickKnob: HTMLElement;
  private readonly eventSource: Window;
  private readonly actionBindings: readonly ActionBinding[];
  private readonly pressedCodes = new Set<string>();
  private readonly activeActionPointers = new Map<number, ActiveActionPointer>();

  private joystickPointerId: number | null = null;
  private joystickVector: Vec2 = { x: 0, y: 0 };
  private pendingActions: Record<InputAction, boolean> = {
    attack: false,
    dash: false,
    interact: false,
  };
  private _enabled = true;
  private destroyed = false;

  constructor(root: ParentNode = document, eventSource: Window = window) {
    this.eventSource = eventSource;
    this.joystickZone = requireElement(root, "joystick-zone");
    this.joystickBase = requireElement(root, "joystick-zone").querySelector<HTMLElement>(
      ".joystick-base",
    ) ?? (() => {
      throw new Error("InputController requires .joystick-base inside #joystick-zone");
    })();
    this.joystickKnob = requireElement(root, "joystick-knob");
    this.actionBindings = [
      { action: "attack", element: requireElement<HTMLButtonElement>(root, "attack-action") },
      { action: "dash", element: requireElement<HTMLButtonElement>(root, "dash-action") },
      { action: "interact", element: requireElement<HTMLButtonElement>(root, "interact-action") },
    ];

    this.joystickZone.addEventListener("pointerdown", this.handleJoystickDown);
    this.joystickZone.addEventListener("pointermove", this.handleJoystickMove);
    this.joystickZone.addEventListener("pointerup", this.handleJoystickEnd);
    this.joystickZone.addEventListener("pointercancel", this.handleJoystickEnd);
    this.joystickZone.addEventListener("lostpointercapture", this.handleJoystickEnd);

    for (const binding of this.actionBindings) {
      this.setActionVisualState(binding.element, false);
      binding.element.addEventListener("pointerdown", this.handleActionDown);
      binding.element.addEventListener("pointerup", this.handleActionEnd);
      binding.element.addEventListener("pointercancel", this.handleActionEnd);
      binding.element.addEventListener("lostpointercapture", this.handleActionEnd);
    }

    this.eventSource.addEventListener("keydown", this.handleKeyDown);
    this.eventSource.addEventListener("keyup", this.handleKeyUp);
    this.eventSource.addEventListener("blur", this.handleBlur);
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(value: boolean) {
    if (this._enabled === value) {
      return;
    }

    this._enabled = value;
    if (!value) {
      this.reset();
    }
  }

  /** Reads current intentions without clearing edge-triggered actions. */
  snapshot(): InputSnapshot {
    if (!this._enabled) {
      return this.emptySnapshot();
    }

    const movement = this.keyboardMovement() ?? this.joystickVector;
    return {
      movement: { ...movement },
      attack: this.pendingActions.attack,
      dash: this.pendingActions.dash,
      interact: this.pendingActions.interact,
    };
  }

  /** Reads one frame and clears all action edges, leaving movement untouched. */
  consume(): InputSnapshot {
    const current = this.snapshot();
    this.pendingActions = { attack: false, dash: false, interact: false };
    return current;
  }

  /** Consumes a single action when systems poll at different rates. */
  consumeAction(action: InputAction): boolean {
    if (!this._enabled) {
      return false;
    }

    const pending = this.pendingActions[action];
    this.pendingActions[action] = false;
    return pending;
  }

  reset(): void {
    const joystickPointerId = this.joystickPointerId;
    this.joystickPointerId = null;
    this.joystickVector = { x: 0, y: 0 };
    this.joystickKnob.style.transform = "";
    this.pressedCodes.clear();
    this.pendingActions = { attack: false, dash: false, interact: false };

    if (
      joystickPointerId !== null &&
      this.joystickZone.hasPointerCapture(joystickPointerId)
    ) {
      this.joystickZone.releasePointerCapture(joystickPointerId);
    }

    const activePointers = [...this.activeActionPointers.values()];
    this.activeActionPointers.clear();
    for (const binding of this.actionBindings) {
      this.setActionVisualState(binding.element, false);
    }

    for (const pointer of activePointers) {
      if (pointer.element.hasPointerCapture(pointer.pointerId)) {
        pointer.element.releasePointerCapture(pointer.pointerId);
      }
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.reset();
    this.destroyed = true;
    this.joystickZone.removeEventListener("pointerdown", this.handleJoystickDown);
    this.joystickZone.removeEventListener("pointermove", this.handleJoystickMove);
    this.joystickZone.removeEventListener("pointerup", this.handleJoystickEnd);
    this.joystickZone.removeEventListener("pointercancel", this.handleJoystickEnd);
    this.joystickZone.removeEventListener("lostpointercapture", this.handleJoystickEnd);

    for (const binding of this.actionBindings) {
      binding.element.removeEventListener("pointerdown", this.handleActionDown);
      binding.element.removeEventListener("pointerup", this.handleActionEnd);
      binding.element.removeEventListener("pointercancel", this.handleActionEnd);
      binding.element.removeEventListener("lostpointercapture", this.handleActionEnd);
    }

    this.eventSource.removeEventListener("keydown", this.handleKeyDown);
    this.eventSource.removeEventListener("keyup", this.handleKeyUp);
    this.eventSource.removeEventListener("blur", this.handleBlur);
  }

  private readonly handleJoystickDown = (event: PointerEvent): void => {
    if (!this._enabled || this.joystickPointerId !== null || !isPrimaryButton(event)) {
      return;
    }

    event.preventDefault();
    this.joystickPointerId = event.pointerId;
    this.joystickZone.setPointerCapture(event.pointerId);
    this.updateJoystick(event);
  };

  private readonly handleJoystickMove = (event: PointerEvent): void => {
    if (!this._enabled || event.pointerId !== this.joystickPointerId) {
      return;
    }

    event.preventDefault();
    this.updateJoystick(event);
  };

  private readonly handleJoystickEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.joystickPointerId) {
      return;
    }

    event.preventDefault();
    this.joystickPointerId = null;
    this.joystickVector = { x: 0, y: 0 };
    this.joystickKnob.style.transform = "";

    if (this.joystickZone.hasPointerCapture(event.pointerId)) {
      this.joystickZone.releasePointerCapture(event.pointerId);
    }
  };

  private readonly handleActionDown = (event: PointerEvent): void => {
    if (!this._enabled || this.activeActionPointers.has(event.pointerId) || !isPrimaryButton(event)) {
      return;
    }

    const element = event.currentTarget;
    if (!(element instanceof HTMLButtonElement)) {
      return;
    }

    const binding = this.actionBindings.find((candidate) => candidate.element === element);
    if (binding === undefined) {
      return;
    }

    event.preventDefault();
    this.pendingActions[binding.action] = true;
    this.activeActionPointers.set(event.pointerId, { ...binding, pointerId: event.pointerId });
    this.setActionVisualState(element, true);
    element.setPointerCapture(event.pointerId);
  };

  private readonly handleActionEnd = (event: PointerEvent): void => {
    const active = this.activeActionPointers.get(event.pointerId);
    if (active === undefined || event.currentTarget !== active.element) {
      return;
    }

    event.preventDefault();
    this.activeActionPointers.delete(event.pointerId);
    const stillPressed = [...this.activeActionPointers.values()].some(
      (pointer) => pointer.element === active.element,
    );
    this.setActionVisualState(active.element, stillPressed);

    if (active.element.hasPointerCapture(event.pointerId)) {
      active.element.releasePointerCapture(event.pointerId);
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this._enabled || !CONTROLLED_CODES.has(event.code)) {
      return;
    }

    event.preventDefault();
    if (this.pressedCodes.has(event.code)) {
      return;
    }

    this.pressedCodes.add(event.code);
    const action = ACTION_BY_CODE[event.code];
    if (action !== undefined) {
      this.pendingActions[action] = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (!CONTROLLED_CODES.has(event.code)) {
      return;
    }

    if (this._enabled) {
      event.preventDefault();
    }
    this.pressedCodes.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.reset();
  };

  private updateJoystick(event: PointerEvent): void {
    const bounds = this.joystickBase.getBoundingClientRect();
    const radius = Math.max(1, Math.min(bounds.width, bounds.height) / 2);
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const raw = clampUnitVector(
      (event.clientX - centerX) / radius,
      (event.clientY - centerY) / radius,
    );

    this.joystickVector = applyRadialDeadzone(raw);
    const knobBounds = this.joystickKnob.getBoundingClientRect();
    const visualRadius = Math.max(0, radius - Math.min(knobBounds.width, knobBounds.height) / 2);
    this.joystickKnob.style.transform = `translate3d(${raw.x * visualRadius}px, ${
      raw.y * visualRadius
    }px, 0)`;
  }

  private keyboardMovement(): Vec2 | null {
    const x =
      Number(this.pressedCodes.has("ArrowRight") || this.pressedCodes.has("KeyD")) -
      Number(this.pressedCodes.has("ArrowLeft") || this.pressedCodes.has("KeyA"));
    const y =
      Number(this.pressedCodes.has("ArrowDown") || this.pressedCodes.has("KeyS")) -
      Number(this.pressedCodes.has("ArrowUp") || this.pressedCodes.has("KeyW"));

    if (x === 0 && y === 0) {
      return null;
    }

    return clampUnitVector(x, y);
  }

  private emptySnapshot(): InputSnapshot {
    return {
      movement: { x: 0, y: 0 },
      attack: false,
      dash: false,
      interact: false,
    };
  }

  private setActionVisualState(element: HTMLButtonElement, active: boolean): void {
    element.classList.toggle("is-active", active);
    element.setAttribute("aria-pressed", String(active));
  }
}

export default InputController;
