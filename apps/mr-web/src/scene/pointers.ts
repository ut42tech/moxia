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
