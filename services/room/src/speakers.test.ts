import { runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { Speakers } from './speakers';

const inRoomStorage = <T>(fn: (speakers: Speakers) => Promise<T>) =>
  runInDurableObject(exports.Room.getByName(crypto.randomUUID()), (_, state) =>
    fn(new Speakers(state.storage)),
  );

describe('Speakers', () => {
  test('remembers a name', async () => {
    const name = await inRoomStorage(async (speakers) => {
      await speakers.remember('u1', '上原');
      return speakers.nameOf('u1');
    });
    expect(name).toBe('上原');
  });

  test('does not know a user who never joined', async () => {
    expect(await inRoomStorage((speakers) => speakers.nameOf('nobody'))).toBeNull();
  });

  test('a second remember replaces the name', async () => {
    const name = await inRoomStorage(async (speakers) => {
      await speakers.remember('u1', '上原');
      await speakers.remember('u1', 'Takuya');
      return speakers.nameOf('u1');
    });
    expect(name).toBe('Takuya');
  });
});
