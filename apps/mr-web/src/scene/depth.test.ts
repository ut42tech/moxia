import { expect, test } from 'vite-plus/test';
import { sessionDepth } from './depth';

const session = (enabledFeatures?: string[]) => ({ enabledFeatures }) as unknown as XRSession;

test('depth is null outside mixed reality', () => {
  expect(sessionDepth(undefined)).toBeNull();
  expect(sessionDepth(null)).toBeNull();
});

test('depth is on only when the session granted depth-sensing', () => {
  expect(sessionDepth(session(['local-floor', 'depth-sensing']))).toBe(true);
  expect(sessionDepth(session(['local-floor']))).toBe(false);
  expect(sessionDepth(session(undefined))).toBe(false);
});
