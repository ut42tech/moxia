type Vec3 = readonly [number, number, number];

/** What the rule looks at, in one space (world). Directions need not be normalised. */
export type PalmView = {
  head: Vec3;
  /** Where the head looks. */
  headForward: Vec3;
  hand: Vec3;
  /** Out of the palm. */
  palmNormal: Vec3;
};

/**
 * Spec 0010's thresholds, as cosines of the angle: between the palm's normal and the
 * direction to the head (`palm`), and between where the head looks and the direction to the
 * hand (`gaze`). Hiding uses wider angles than showing, so the button does not flicker.
 */
export const PALM_RULE = {
  /** Shows within about 45° of facing the head… */
  showPalm: Math.cos((45 * Math.PI) / 180),
  /** …and hides past about 65°. */
  hidePalm: Math.cos((65 * Math.PI) / 180),
  /** Shows when the hand is within about 35° of where the user looks… */
  showGaze: Math.cos((35 * Math.PI) / 180),
  /** …and hides past about 50°. */
  hideGaze: Math.cos((50 * Math.PI) / 180),
};

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function cosBetween(a: Vec3, b: Vec3): number {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = Math.hypot(...a) * Math.hypot(...b);
  return len === 0 ? -1 : dot / len;
}

/**
 * Whether the palm's button shows (spec 0010): the palm faces the user's head and the user
 * looks at the hand. Keeps its answer between the show and hide thresholds.
 */
export class PalmRule {
  private shown = false;

  update(view: PalmView): boolean {
    const palm = cosBetween(view.palmNormal, sub(view.head, view.hand));
    const gaze = cosBetween(view.headForward, sub(view.hand, view.head));
    this.shown = this.shown
      ? palm >= PALM_RULE.hidePalm && gaze >= PALM_RULE.hideGaze
      : palm >= PALM_RULE.showPalm && gaze >= PALM_RULE.showGaze;
    return this.shown;
  }
}
