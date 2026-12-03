import { expect, test } from 'vite-plus/test';
import {
  askBeforeMixedReality,
  mayStartInMixedReality,
  type MicPermission,
} from './mic-permission';

test.each([
  ['prompt', 1],
  ['granted', 0],
  ['denied', 0],
  ['unknown', 0],
] as const)('on the 2D page, %s asks %d times', async (state, asks) => {
  let asked = 0;
  await askBeforeMixedReality({ query: async () => state, ask: async () => void asked++ });
  expect(asked).toBe(asks);
});

test('a refused or failing ask does not throw', async () => {
  await expect(
    askBeforeMixedReality({
      query: async () => 'prompt',
      ask: async () => {
        throw new DOMException('denied', 'NotAllowedError');
      },
    }),
  ).resolves.toBeUndefined();
});

test.each([
  ['granted', true],
  ['unknown', true],
  ['prompt', false],
  ['denied', false],
] as const)('in mixed reality, %s may start: %s', (state: MicPermission, may) => {
  expect(mayStartInMixedReality(state)).toBe(may);
});
