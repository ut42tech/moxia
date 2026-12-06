import { GALLERY_PAGE_SIZE, IMAGE_IN_PROGRESS_MS, type GalleryPage } from '@moxia/protocol';
import type { AuthRpc } from '@moxia/protocol/rpc';
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import app from '../src/index';

const users: Record<string, { id: string; name: string }> = {
  owner: { id: 'owner', name: '上原' },
  other: { id: 'other', name: '瀬戸崎' },
};
const fakeAuth: AuthRpc = {
  ping: async () => 'pong',
  sessionUser: async (token) => users[token] ?? null,
};
const signedIn = { ...env, AUTH: fakeAuth };
const as = (token: string) => ({ Authorization: `Bearer ${token}` });

type Drawing = {
  id?: string;
  userId?: string;
  roomId?: string;
  status?: 'pending' | 'done' | 'error';
  reason?: string | null;
  prompt?: string;
  requestedAt?: number;
};

/** One drawing in agent's database, and its file when it is done. */
async function drawing(d: Drawing = {}) {
  const row = {
    id: crypto.randomUUID(),
    userId: 'owner',
    roomId: 'r1',
    status: 'done' as const,
    reason: null,
    prompt: '森の中の教室',
    requestedAt: Date.now(),
    ...d,
  };
  const done = row.status === 'done';
  await env.AGENT_DB.prepare(
    `INSERT INTO agent_images (id, user_id, room_id, request_id, status, reason, prompt, model,
       width, height, requested_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'm', ?, ?, ?, ?)`,
  )
    .bind(
      row.id,
      row.userId,
      row.roomId,
      crypto.randomUUID(),
      row.status,
      row.reason,
      row.prompt,
      done ? 1536 : null,
      done ? 1024 : null,
      row.requestedAt,
      row.status === 'pending' ? null : row.requestedAt + 1,
    )
    .run();
  if (done) {
    await env.IMAGES.put(`images/${row.id}`, new Uint8Array([1, 2, 3]), {
      httpMetadata: { contentType: 'image/png' },
    });
  }
  return row;
}

async function room(title: string | null) {
  const id = crypto.randomUUID();
  await env.ROOM_DB.prepare(
    'INSERT INTO rooms (id, title, created_by, created_at, last_active_at) VALUES (?, ?, ?, 1, 1)',
  )
    .bind(id, title, 'owner')
    .run();
  return id;
}

async function shareInto(roomId: string, imageId: string, deleted = false) {
  await env.ROOM_DB.prepare(
    `INSERT INTO shared_items (id, room_id, kind, image_id, shared_by, shared_at, deleted_by, deleted_at)
     VALUES (?, ?, 'image', ?, 'owner', 1, ?, ?)`,
  )
    .bind(crypto.randomUUID(), roomId, imageId, deleted ? 'other' : null, deleted ? 2 : null)
    .run();
}

const picture = (id: string, token: string) =>
  app.request(`/images/${id}`, { headers: as(token) }, signedIn);

async function gallery(token: string, before?: number): Promise<GalleryPage> {
  const query = before === undefined ? '' : `?before=${before}`;
  const res = await app.request(`/me/images${query}`, { headers: as(token) }, signedIn);
  expect(res.status).toBe(200);
  return (await res.json()) as GalleryPage;
}

describe('GET /images/:id (spec 0011)', () => {
  test('the owner gets their picture, immutable and private to caches', async () => {
    const { id } = await drawing();
    const res = await picture(id, 'owner');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  test('another user gets 404 until it is shared, then 200', async () => {
    const { id } = await drawing();
    expect((await picture(id, 'other')).status).toBe(404);
    await shareInto(await room('研究室'), id);
    expect((await picture(id, 'other')).status).toBe(200);
  });

  test('a deleted share still makes the picture readable', async () => {
    const { id } = await drawing();
    await shareInto(await room(null), id, true);
    expect((await picture(id, 'other')).status).toBe(200);
  });

  test('an unknown id and a malformed one are 404, the same as a forbidden one', async () => {
    expect((await picture(crypto.randomUUID(), 'owner')).status).toBe(404);
    expect((await picture('not-a-uuid', 'owner')).status).toBe(404);
  });

  test('no session is 401', async () => {
    const { id } = await drawing();
    expect((await app.request(`/images/${id}`, {}, signedIn)).status).toBe(401);
  });
});

describe('GET /me/images (spec 0011)', () => {
  test('lists only the user’s pictures, newest first, with room titles and prompts', async () => {
    const titled = await room('研究室');
    const untitled = await room(null);
    const userId = crypto.randomUUID();
    users[userId] = { id: userId, name: 'x' };
    const older = await drawing({ userId, roomId: titled, requestedAt: 1000 });
    const newer = await drawing({ userId, roomId: untitled, requestedAt: 2000, prompt: '海' });
    await drawing({ userId: 'someone', requestedAt: 3000 });

    const page = await gallery(userId);
    expect(page).toEqual({
      images: [
        {
          id: newer.id,
          roomId: untitled,
          roomTitle: null,
          status: 'done',
          reason: null,
          prompt: '海',
          aspect: 1.5,
          requestedAt: 2000,
        },
        {
          id: older.id,
          roomId: titled,
          roomTitle: '研究室',
          status: 'done',
          reason: null,
          prompt: '森の中の教室',
          aspect: 1.5,
          requestedAt: 1000,
        },
      ],
      next: null,
    });
  });

  test('pages of GALLERY_PAGE_SIZE with next, and before pages on', async () => {
    const userId = crypto.randomUUID();
    users[userId] = { id: userId, name: 'x' };
    for (let i = 1; i <= GALLERY_PAGE_SIZE + 2; i++) await drawing({ userId, requestedAt: i });
    const first = await gallery(userId);
    expect(first.images).toHaveLength(GALLERY_PAGE_SIZE);
    expect(first.images[0]?.requestedAt).toBe(GALLERY_PAGE_SIZE + 2);
    expect(first.next).toBe(3);
    const second = await gallery(userId, first.next ?? undefined);
    expect(second.images.map((i) => i.requestedAt)).toEqual([2, 1]);
    expect(second.next).toBeNull();
  });

  test('a pending drawing older than IMAGE_IN_PROGRESS_MS lists as error failed', async () => {
    const userId = crypto.randomUUID();
    users[userId] = { id: userId, name: 'x' };
    await drawing({
      userId,
      status: 'pending',
      requestedAt: Date.now() - IMAGE_IN_PROGRESS_MS - 1,
    });
    await drawing({ userId, status: 'pending', requestedAt: Date.now() });
    const { images } = await gallery(userId);
    expect(images.map((i) => [i.status, i.reason, i.aspect])).toEqual([
      ['pending', null, null],
      ['error', 'failed', null],
    ]);
  });

  test('no session is 401', async () => {
    expect((await app.request('/me/images', {}, signedIn)).status).toBe(401);
  });
});
