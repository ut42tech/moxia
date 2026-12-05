import { EventDispatcher, Matrix4, Quaternion, Vector3, type WebXRManager } from 'three';
import { expect, test, vi } from 'vite-plus/test';
import { LocalSpace } from './local-space';

const worldSpace = { name: 'world' } as unknown as XRReferenceSpace;
const localSpace = { name: 'local' } as unknown as XRReferenceSpace;

/** The `local` origin seen from the world space: turned 90° about y, moved (1, 0, -2). */
const localInWorld = new Matrix4().compose(
  new Vector3(1, 0, -2),
  new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
  new Vector3(1, 1, 1),
);

/**
 * A frame that knows how `local` sits in the world space and answers `getPose(space, base)`
 * as a browser does: the pose of `space` in `base`'s coordinates, in either direction.
 */
function fakeFrame() {
  return {
    getPose: vi.fn((space: XRSpace, base: XRSpace) => {
      const m =
        space === localSpace && base === worldSpace
          ? localInWorld.clone()
          : space === worldSpace && base === localSpace
            ? localInWorld.clone().invert()
            : null;
      return m && { transform: { matrix: new Float32Array(m.elements) } };
    }),
  } as unknown as XRFrame & { getPose: ReturnType<typeof vi.fn> };
}

class FakeXr extends EventDispatcher<{ sessionstart: {}; sessionend: {} }> {
  session: XRSession | null = null;
  resolve: (space: XRReferenceSpace) => void = () => {};
  readonly requestReferenceSpace = vi.fn(
    (_type: XRReferenceSpaceType) =>
      new Promise<XRReferenceSpace>((resolve) => {
        this.resolve = resolve;
      }),
  );
  getSession() {
    return this.session;
  }
  getReferenceSpace() {
    return this.session === null ? null : worldSpace;
  }
  start() {
    this.session = { requestReferenceSpace: this.requestReferenceSpace } as unknown as XRSession;
    this.dispatchEvent({ type: 'sessionstart' });
  }
  end() {
    this.session = null;
    this.dispatchEvent({ type: 'sessionend' });
  }
}

const asManager = (xr: FakeXr) => xr as unknown as WebXRManager;

test('is null without a session or a frame', () => {
  const space = new LocalSpace(asManager(new FakeXr()));
  expect(space.update(fakeFrame())).toBeNull();
  expect(space.update(undefined)).toBeNull();
});

test('requests local on session start and returns local ← world, the inverse of local in world', async () => {
  const xr = new FakeXr();
  const space = new LocalSpace(asManager(xr));
  xr.start();
  expect(xr.requestReferenceSpace).toHaveBeenCalledWith('local');
  expect(space.update(fakeFrame())).toBeNull(); // the space has not resolved yet

  xr.resolve(localSpace);
  await Promise.resolve();
  const frame = fakeFrame();
  const localFromWorld = space.update(frame);
  expect(localFromWorld).not.toBeNull();
  expect(localFromWorld!.elements).toEqual(
    Array.from(new Float32Array(localInWorld.clone().invert().elements)),
  );
  // The local origin, given in world coordinates, maps to (0, 0, 0) in local coordinates.
  const origin = new Vector3(1, 0, -2).applyMatrix4(localFromWorld!);
  expect(origin.length()).toBeCloseTo(0, 6);
  expect(frame.getPose).toHaveBeenCalledWith(worldSpace, localSpace);
});

test('drops the space on session end, and ignores a space that resolves after it', async () => {
  const xr = new FakeXr();
  const space = new LocalSpace(asManager(xr));
  xr.start();
  xr.resolve(localSpace);
  await Promise.resolve();
  xr.end();
  expect(space.update(fakeFrame())).toBeNull();

  xr.start();
  const late = xr.resolve;
  xr.end();
  late(localSpace);
  await Promise.resolve();
  expect(space.update(fakeFrame())).toBeNull();
});

test('requests local at once when made during a session, and stops listening on dispose', async () => {
  const xr = new FakeXr();
  xr.session = { requestReferenceSpace: xr.requestReferenceSpace } as unknown as XRSession;
  const space = new LocalSpace(asManager(xr));
  expect(xr.requestReferenceSpace).toHaveBeenCalledTimes(1);
  xr.resolve(localSpace);
  await Promise.resolve();
  expect(space.update(fakeFrame())).not.toBeNull();

  space.dispose();
  expect(space.update(fakeFrame())).toBeNull();
  xr.start();
  expect(xr.requestReferenceSpace).toHaveBeenCalledTimes(1);
});
