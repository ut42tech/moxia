import { expect, test } from 'vite-plus/test';
import { PALM_RULE, PalmRule, type PalmView } from './palm-rule';

// The head at the origin looking down -Z; the hand 40 cm in front, a little low.
const looking: PalmView = {
  head: [0, 0, 0],
  headForward: [0, 0, -1],
  hand: [0, -0.1, -0.4],
  palmNormal: [0, 0.24, 0.97], // toward the head
};

test('shows when the palm faces the head and the head looks at the hand', () => {
  expect(new PalmRule().update(looking)).toBe(true);
});

test('stays hidden when the palm faces away', () => {
  expect(new PalmRule().update({ ...looking, palmNormal: [0, 0, -1] })).toBe(false);
});

test('stays hidden when the user looks elsewhere, even with the palm toward them', () => {
  expect(new PalmRule().update({ ...looking, headForward: [1, 0, 0] })).toBe(false);
});

test('once shown it keeps showing between the hide and show thresholds', () => {
  const rule = new PalmRule();
  rule.update(looking);
  // About 55° between the palm and the head: under the show threshold, over the hide one.
  const tilted: PalmView = { ...looking, palmNormal: [0.82, 0.14, 0.56] };
  expect(rule.update(tilted)).toBe(true);
  expect(new PalmRule().update(tilted)).toBe(false);
});

test('hides when the palm turns past the hide threshold', () => {
  const rule = new PalmRule();
  rule.update(looking);
  expect(rule.update({ ...looking, palmNormal: [1, 0, 0] })).toBe(false);
});

test('the thresholds hide at a wider angle than they show', () => {
  expect(PALM_RULE.hidePalm).toBeLessThan(PALM_RULE.showPalm);
  expect(PALM_RULE.hideGaze).toBeLessThan(PALM_RULE.showGaze);
});
