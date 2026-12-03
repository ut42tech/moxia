import { expect, test } from 'vite-plus/test';
import { levelFraction } from './level-meter';
import { GATE } from './voice-gate';

test.each([
  [-Infinity, 0],
  [-100, 0],
  [-80, 0],
  [-40, 0.5],
  [0, 1],
  [6, 1],
])('%d dBFS fills %d of the meter', (dbfs, fraction) => {
  expect(levelFraction(dbfs)).toBeCloseTo(fraction);
});

test('the threshold mark sits where the gate opens', () => {
  expect(levelFraction(GATE.thresholdDbfs)).toBeCloseTo((80 + GATE.thresholdDbfs) / 80);
});
