import { describe, expect, test } from 'vite-plus/test';
import { turnOffRays } from './pointers';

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
