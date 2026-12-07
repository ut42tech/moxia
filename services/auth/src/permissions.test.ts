import { describe, expect, it } from 'vite-plus/test';
import { roles } from './permissions';

describe('permissions', () => {
  it('operator has every permission; user has none', () => {
    const all = { account: ['list', 'invite'], operator: ['appoint', 'dismiss'] } as const;
    expect(
      roles.operator.authorize({ account: [...all.account], operator: [...all.operator] }).success,
    ).toBe(true);
    expect(roles.user.authorize({ account: ['list'] }).success).toBe(false);
    expect(roles.user.authorize({ operator: ['appoint'] }).success).toBe(false);
  });
});
