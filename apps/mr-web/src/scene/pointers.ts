type Hand = { toggleSubPointer(kind: 'ray', enabled: boolean): boolean };

/** The part of IWSDK's `world.input` this needs. */
export type PointerInput = { xr: { multiPointers: Record<'left' | 'right', Hand> } };

/**
 * No rays in immersive sessions (ADR 0029): hands and controllers press (touch) and grab
 * only. Call at every session start. To bring rays back, stop calling this; the window's
 * parts that refuse touch then still take the ray.
 */
export function turnOffRays(input: PointerInput): void {
  input.xr.multiPointers.left.toggleSubPointer('ray', false);
  input.xr.multiPointers.right.toggleSubPointer('ray', false);
}

/** A hand's cursor in IWSDK 1.1.0: `MultiPointer.cursorVisual.cursor` (private in its types). */
type WithCursor = { cursorVisual?: { cursor?: { removeFromParent(): unknown } } };

/**
 * No cursor dot in immersive sessions. IWSDK draws one where any of a hand's pointers meets
 * something, touch and grab too; with rays off it only suggests a ray that is not there.
 * The parts a hand is near show it themselves (hover). Reads IWSDK's private `cursorVisual`;
 * if a later IWSDK renames it, this does nothing and the cursor shows again.
 */
export function hideCursors(input: {
  xr: { multiPointers: Record<'left' | 'right', unknown> };
}): void {
  for (const hand of [input.xr.multiPointers.left, input.xr.multiPointers.right]) {
    (hand as WithCursor).cursorVisual?.cursor?.removeFromParent();
  }
}

/** What of an object `GrabFirst` reads: whether it is one of the parts, or inside one. */
type Part = { parent: Part | null };
type SubPointer = {
  getIntersection(): { object: Part } | undefined;
  getPointerCapture?(): unknown;
};
type GrabHand = {
  toggleSubPointer(kind: 'touch', enabled: boolean): boolean;
  getPointer(kind: 'grab' | 'touch'): SubPointer;
};

/** The part of IWSDK's `world.input` `GrabFirst` needs. */
export type GrabFirstInput = { xr: { multiPointers: Record<'left' | 'right', GrabHand> } };

/**
 * Parts that a hand grabs even next to something a finger can touch, such as a window's move
 * bar under its scrollable text. IWSDK ranks touch over grab, and touch takes over within 15
 * cm of anything touchable, so a pinch on such a part would otherwise never start. Each
 * frame, a hand whose grab would land on one of these parts has its touch turned off; any
 * other hand has it on. Nothing changes while a hand holds or presses something.
 */
export class GrabFirst {
  private readonly parts = new Set<Part>();

  /** Makes `part` (and what is inside it) grab-first; returns the undo. */
  add(part: Part): () => void {
    this.parts.add(part);
    return () => this.parts.delete(part);
  }

  update(input: GrabFirstInput): void {
    for (const hand of [input.xr.multiPointers.left, input.xr.multiPointers.right]) {
      const grab = hand.getPointer('grab');
      if (grab.getPointerCapture?.() || hand.getPointer('touch').getPointerCapture?.()) continue;
      hand.toggleSubPointer('touch', !this.covers(grab.getIntersection()?.object));
    }
  }

  private covers(object: Part | undefined): boolean {
    for (let o = object ?? null; o !== null; o = o.parent) if (this.parts.has(o)) return true;
    return false;
  }
}

/** A fingertip presses a button when it is within this distance of it (IWSDK's own value). */
export const PRESS_RADIUS_M = 0.02;
/**
 * ...and lets go only when it is this far from it. IWSDK ends a press at the same distance it
 * starts one, so hand-tracking noise of a few millimetres around 2 cm made down, up, down, up
 * and one tap clicked twice (a Draw tap started two generations). The gap must be wider than
 * that noise.
 */
export const RELEASE_RADIUS_M = 0.04;

/**
 * What of IWSDK 1.1.0's touch sub-pointer (`@pmndrs/pointer-events` `Pointer`) this reads and
 * writes: its live `options.downRadius`, which the pointer compares the fingertip distance with
 * every frame, and the buttons it holds down.
 */
type TouchPress = {
  /** Typed `PointerOptions`, which has no `downRadius`; the touch pointer's has. */
  options: object;
  getButtonsDown(): ReadonlySet<unknown>;
};
type PressHand = { getPointer(kind: 'touch'): TouchPress };

/** The part of IWSDK's `world.input` `applyPressHysteresis` needs. */
export type PressInput = { xr: { multiPointers: Record<'left' | 'right', PressHand> } };

/**
 * Release hysteresis for every touch-pressable element (hands and controllers' tips). IWSDK
 * offers no setting for it, so each frame the touch pointer's `downRadius` is the press radius
 * while it holds nothing down and the release radius while it holds a press. Call it every
 * frame, before IWSDK moves the pointers if it can.
 */
export function applyPressHysteresis(input: PressInput): void {
  for (const hand of [input.xr.multiPointers.left, input.xr.multiPointers.right]) {
    const touch = hand.getPointer('touch');
    (touch.options as { downRadius?: number }).downRadius =
      touch.getButtonsDown().size > 0 ? RELEASE_RADIUS_M : PRESS_RADIUS_M;
  }
}
