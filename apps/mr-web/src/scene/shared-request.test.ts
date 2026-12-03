import { expect, test } from 'vite-plus/test';
import type { SpaceSource } from '../room/shared-space';
import { requestSharedSpace, type SharedRequestSession } from './shared-request';

function fakeSession(opts: { enabledFeatures?: string[]; request: () => Promise<SpaceSource> }) {
  const frames: (() => void)[] = [];
  const asked: string[] = [];
  const session: SharedRequestSession & { frame(): void; asked: string[] } = {
    enabledFeatures: opts.enabledFeatures,
    requestAnimationFrame: (cb) => frames.push(cb),
    requestReferenceSpace: (type) => {
      asked.push(type);
      return opts.request();
    },
    frame: () => frames.splice(0).forEach((cb) => cb()),
    asked,
  };
  return session;
}

const sharedSpace = () => Object.assign(new EventTarget(), { UUId: '' }) as SpaceSource;

test('asks for the shared space on the first frame, not before', async () => {
  const space = sharedSpace();
  const session = fakeSession({
    enabledFeatures: ['local-floor', 'shared'],
    request: async () => space,
  });
  const result = requestSharedSpace(session);
  await Promise.resolve();
  expect(session.asked).toEqual([]);
  session.frame();
  expect(session.asked).toEqual(['shared']);
  await expect(result).resolves.toEqual({ space, note: 'shared: granted, space ok' });
});

test('a refused request gives no space and says why', async () => {
  const session = fakeSession({
    enabledFeatures: ['local-floor'],
    request: async () => {
      throw new DOMException('Reference space type not supported', 'NotSupportedError');
    },
  });
  const result = requestSharedSpace(session);
  session.frame();
  await expect(result).resolves.toEqual({
    space: null,
    note: 'shared: not granted, NotSupportedError: Reference space type not supported',
  });
});

test('a browser without enabledFeatures is reported as unknown', async () => {
  const space = sharedSpace();
  const session = fakeSession({ request: async () => space });
  const result = requestSharedSpace(session);
  session.frame();
  expect((await result).note).toBe('shared: feature ?, space ok');
});
