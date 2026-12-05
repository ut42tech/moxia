import { expect, test, vi } from 'vite-plus/test';
import { granted, requestSessionFeatures, SESSION_FEATURES } from './session-features';

function fakeXr() {
  return {
    requestSession: vi.fn(async (_mode: string, _init?: XRSessionInit) => ({}) as XRSession),
    offerSession: vi.fn(async (_mode: string, _init?: XRSessionInit) => ({}) as XRSession),
  };
}

test('adds shared and html-in-canvas to the optional features of both calls, keeping the rest', async () => {
  const xr = fakeXr();
  const { requestSession, offerSession } = xr;
  requestSessionFeatures(xr, SESSION_FEATURES);
  await xr.requestSession('immersive-ar', {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['hand-tracking'],
  });
  await xr.offerSession('immersive-ar', {});
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['hand-tracking', 'shared', 'html-in-canvas'],
  });
  expect(offerSession).toHaveBeenCalledWith('immersive-ar', {
    optionalFeatures: ['shared', 'html-in-canvas'],
  });
});

test('does not add a feature twice, also when wrapped twice', async () => {
  const xr = fakeXr();
  const { requestSession } = xr;
  requestSessionFeatures(xr, SESSION_FEATURES);
  requestSessionFeatures(xr, SESSION_FEATURES);
  await xr.requestSession('immersive-ar', { optionalFeatures: ['shared'] });
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', {
    optionalFeatures: ['shared', 'html-in-canvas'],
  });
});

test('works without offerSession and without options', async () => {
  const xr = { requestSession: fakeXr().requestSession };
  const { requestSession } = xr;
  requestSessionFeatures(xr, SESSION_FEATURES);
  await xr.requestSession('immersive-ar');
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', {
    optionalFeatures: ['shared', 'html-in-canvas'],
  });
});

test('granted is false without a session or without enabledFeatures', () => {
  expect(granted(undefined, 'shared')).toBe(false);
  expect(granted({} as XRSession, 'shared')).toBe(false);
});

test('granted is true for the features the session lists', () => {
  const session = { enabledFeatures: ['shared'] } as unknown as XRSession;
  expect(granted(session, 'shared')).toBe(true);
  expect(granted(session, 'html-in-canvas')).toBe(false);
});
