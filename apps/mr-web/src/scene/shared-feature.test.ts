import { expect, test, vi } from 'vite-plus/test';
import { requestSharedFeature } from './shared-feature';

function fakeXr() {
  return {
    requestSession: vi.fn(async (_mode: string, _init?: XRSessionInit) => ({}) as XRSession),
    offerSession: vi.fn(async (_mode: string, _init?: XRSessionInit) => ({}) as XRSession),
  };
}

test('adds shared to the optional features of both calls, keeping the rest', async () => {
  const xr = fakeXr();
  const { requestSession, offerSession } = xr;
  requestSharedFeature(xr);
  await xr.requestSession('immersive-ar', {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['hand-tracking'],
  });
  await xr.offerSession('immersive-ar', {});
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['hand-tracking', 'shared'],
  });
  expect(offerSession).toHaveBeenCalledWith('immersive-ar', { optionalFeatures: ['shared'] });
});

test('does not add shared twice, also when wrapped twice', async () => {
  const xr = fakeXr();
  const { requestSession } = xr;
  requestSharedFeature(xr);
  requestSharedFeature(xr);
  await xr.requestSession('immersive-ar', { optionalFeatures: ['shared'] });
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', { optionalFeatures: ['shared'] });
});

test('works without offerSession and without options', async () => {
  const xr = { requestSession: fakeXr().requestSession };
  const { requestSession } = xr;
  requestSharedFeature(xr);
  await xr.requestSession('immersive-ar');
  expect(requestSession).toHaveBeenCalledWith('immersive-ar', { optionalFeatures: ['shared'] });
});
