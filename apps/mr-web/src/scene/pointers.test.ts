import { describe, expect, test } from 'vite-plus/test';
import { GrabFirst, hideCursors, turnOffRays } from './pointers';

describe('turnOffRays', () => {
  test('turns off both hands’ rays, in every session', () => {
    const calls: string[] = [];
    const hand = (name: string) => ({
      toggleSubPointer: (kind: 'ray', enabled: boolean) => {
        calls.push(`${name} ${kind} ${enabled}`);
        return true;
      },
    });
    const input = { xr: { multiPointers: { left: hand('left'), right: hand('right') } } };
    turnOffRays(input);
    expect(calls).toEqual(['left ray false', 'right ray false']);
    turnOffRays(input);
    expect(calls).toHaveLength(4);
  });
});

describe('GrabFirst', () => {
  type Part = { parent: Part | null };
  const root: Part = { parent: null };
  const bar: Part = { parent: root };
  const barMark: Part = { parent: bar };
  const text: Part = { parent: root };

  function hand(name: string, calls: string[], at: () => Part | undefined, held = false) {
    const pointer = (kind: string) => ({
      getIntersection: () => (kind === 'grab' && at() ? { object: at()! } : undefined),
      getPointerCapture: () => (held && kind === 'grab' ? {} : undefined),
    });
    return {
      toggleSubPointer: (kind: 'touch', on: boolean) => {
        calls.push(`${name} ${kind} ${on}`);
        return true;
      },
      getPointer: pointer,
    };
  }

  test('a hand about to grab a grab-first part loses touch; the other keeps it', () => {
    const calls: string[] = [];
    const first = new GrabFirst();
    first.add(bar);
    let left: Part | undefined = barMark;
    const input = {
      xr: {
        multiPointers: {
          left: hand('left', calls, () => left),
          right: hand('right', calls, () => text),
        },
      },
    };
    first.update(input);
    expect(calls).toEqual(['left touch false', 'right touch true']);
    left = undefined;
    first.update(input);
    expect(calls.slice(2)).toEqual(['left touch true', 'right touch true']);
  });

  test('nothing changes while a hand holds something', () => {
    const calls: string[] = [];
    const first = new GrabFirst();
    first.add(bar);
    const input = {
      xr: {
        multiPointers: {
          left: hand('left', calls, () => text, true),
          right: hand('right', calls, () => undefined),
        },
      },
    };
    first.update(input);
    expect(calls).toEqual(['right touch true']);
  });

  test('a removed part is no longer grab-first', () => {
    const calls: string[] = [];
    const first = new GrabFirst();
    const remove = first.add(bar);
    remove();
    const input = {
      xr: {
        multiPointers: {
          left: hand('left', calls, () => bar),
          right: hand('right', calls, () => undefined),
        },
      },
    };
    first.update(input);
    expect(calls).toEqual(['left touch true', 'right touch true']);
  });
});

describe('hideCursors', () => {
  test('takes each hand’s cursor out of the scene, and tolerates an IWSDK without one', () => {
    const removed: string[] = [];
    const hand = (name: string) => ({
      cursorVisual: { cursor: { removeFromParent: () => removed.push(name) } },
    });
    hideCursors({ xr: { multiPointers: { left: hand('left'), right: {} } } });
    expect(removed).toEqual(['left']);
  });
});
