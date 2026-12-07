import { TouchPointer } from '@iwsdk/core';
import { describe, expect, test } from 'vite-plus/test';
import {
  applyPressHysteresis,
  GrabFirst,
  hideCursors,
  PRESS_RADIUS_M,
  RELEASE_RADIUS_M,
  turnOffRays,
} from './pointers';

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

describe('applyPressHysteresis', () => {
  test('pins the IWSDK internals it relies on', () => {
    // If IWSDK renames these, the hysteresis would silently stop: fail here instead.
    const origin = { indexTipSpaces: { left: {}, right: {} } };
    const { pointer } = new TouchPointer({} as never, origin as never, 'left');
    expect((pointer.options as { downRadius?: number }).downRadius).toBe(PRESS_RADIUS_M);
    expect(pointer.getButtonsDown()).toBeInstanceOf(Set);
  });

  /** A touch pointer that decides down and up the way @pmndrs/pointer-events does. */
  function hand() {
    const down = new Set<number>();
    const events: string[] = [];
    const pointer = {
      options: { downRadius: PRESS_RADIUS_M as number | undefined },
      getButtonsDown: () => down,
    };
    const input = {
      xr: { multiPointers: { left: { getPointer: () => pointer }, right: hand0() } },
    };
    function hand0() {
      return {
        getPointer: () => ({ options: {}, getButtonsDown: () => new Set<number>() }),
      };
    }
    /** One frame: our update, then the pointer's own check at this fingertip distance. */
    const frame = (distanceCm: number) => {
      applyPressHysteresis(input);
      const isDown = distanceCm / 100 <= pointer.options.downRadius!;
      if (isDown === down.has(0)) return;
      if (isDown) down.add(0);
      else down.delete(0);
      events.push(isDown ? 'down' : 'up');
    };
    return { frame, events };
  }

  test('one tap is one press: jitter near 2 cm does not release; 4 cm does', () => {
    const { frame, events } = hand();
    for (const cm of [5, 1.9, 2.5, 1.8, 2.6, 3.9, 2.1]) frame(cm);
    expect(events).toEqual(['down']);
    frame(4.1);
    expect(events).toEqual(['down', 'up']);
  });

  test('after a release a new press needs 2 cm again', () => {
    const { frame, events } = hand();
    for (const cm of [1.9, 4.5, 3, 2.5, 1.9]) frame(cm);
    expect(events).toEqual(['down', 'up', 'down']);
  });

  test('the release radius is wider than the press radius', () => {
    expect(RELEASE_RADIUS_M).toBeGreaterThan(PRESS_RADIUS_M);
  });
});
