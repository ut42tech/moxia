import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { FakeAgent } from '../test/fake-agent';
import { join, send, settle, type Got } from '../test/sockets';

const pose = { position: [0, 1.65, -0.6], quaternion: [0, 0, 0, 1] };
const moved = { position: [0.4, 1.7, -0.6], quaternion: [0, 0.7071, 0, 0.7071] };

/** A created room whose agents are one fake; A (u1) and B (u2) are in it. */
async function imageRoom() {
  const id = crypto.randomUUID();
  const stub = exports.Room.getByName(id);
  await stub.create({ id, createdBy: 'u1', createdAt: 1 });
  const agent = new FakeAgent();
  await runInDurableObject(stub, (room) => {
    room.agents = () => agent;
  });
  const a = await join(id, 'u1', '上原');
  const b = await join(id, 'u2', '瀬戸崎');
  return { id, stub, agent, a, b };
}

const panels = (got: Got[]) => {
  const latest = new Map<string, Got>();
  for (const m of got) {
    if (m.type === 'item' && m.itemId !== 'test-object') latest.set(String(m.itemId), m);
    if (m.type === 'item-removed') latest.delete(String(m.itemId));
  }
  return [...latest.values()];
};

const shares = (roomId: string) =>
  env.DB.prepare('SELECT * FROM shared_items WHERE room_id = ? ORDER BY shared_at, id')
    .bind(roomId)
    .all<Record<string, unknown>>()
    .then((r) => r.results);

/** A shares a picture the fake agent says is A's; returns the panel B received. */
async function share(room: Awaited<ReturnType<typeof imageRoom>>, imageId = crypto.randomUUID()) {
  room.agent.shareable.set(`u1:${imageId}`, 1.5);
  send(room.a.ws, { type: 'image-share', imageId, ...pose });
  await settle();
  const panel = panels(room.b.got).find(
    (p) => (p.content as { imageId?: string }).imageId === imageId,
  );
  if (panel === undefined) throw new Error('no panel');
  return { imageId, itemId: String(panel.itemId) };
}

describe('drawing (spec 0011)', () => {
  test("image-request asks the user's agent", async () => {
    const { id, agent, a } = await imageRoom();
    const requestId = crypto.randomUUID();
    send(a.ws, { type: 'image-request', requestId });
    await settle();
    expect(agent.drawings).toEqual([{ roomId: id, userId: 'u1', requestId }]);
  });

  test('an agent that cannot start a drawing gives the asker an image error', async () => {
    const { agent, a, b } = await imageRoom();
    agent.failWith = new Error('agent down');
    const requestId = crypto.randomUUID();
    send(a.ws, { type: 'image-request', requestId });
    await settle();
    expect(a.got.filter((m) => m.type === 'agent-output')).toEqual([
      {
        type: 'agent-output',
        requestId,
        kind: 'image',
        status: 'error',
        imageId: null,
        reason: 'failed',
      },
    ]);
    expect(b.got.filter((m) => m.type === 'agent-output')).toEqual([]);
  });
});

describe('sharing (spec 0011)', () => {
  test("a share of the user's picture adds a panel at the sent pose for everyone, and logs it", async () => {
    const room = await imageRoom();
    const { imageId, itemId } = await share(room);
    const expected = {
      type: 'item',
      itemId,
      ...pose,
      heldBy: null,
      content: { kind: 'image', imageId, aspect: 1.5, sharedBy: '上原', width: 0.6 },
    };
    expect(panels(room.a.got)).toEqual([expected]);
    expect(panels(room.b.got)).toEqual([expected]);
    expect(await shares(room.id)).toEqual([
      {
        id: itemId,
        room_id: room.id,
        kind: 'image',
        image_id: imageId,
        shared_by: 'u1',
        shared_at: expect.any(Number),
        deleted_by: null,
        deleted_at: null,
      },
    ]);
  });

  test('refuses to share a picture the user does not own or that is not done', async () => {
    const room = await imageRoom();
    const imageId = crypto.randomUUID();
    room.agent.shareable.set(`u2:${imageId}`, 1.5);
    send(room.a.ws, { type: 'image-share', imageId, ...pose });
    await settle();
    expect(panels(room.b.got)).toEqual([]);
    expect(await shares(room.id)).toEqual([]);
  });

  test('two shares of one picture make two panels', async () => {
    const room = await imageRoom();
    const { imageId } = await share(room);
    await share(room, imageId);
    expect(panels(room.b.got)).toHaveLength(2);
    expect(await shares(room.id)).toHaveLength(2);
  });

  test('on join every panel and the cube are sent', async () => {
    const room = await imageRoom();
    const first = await share(room);
    const second = await share(room);
    const c = await join(room.id, 'u3', '三人目');
    expect(panels(c.got).map((p) => p.itemId)).toEqual([first.itemId, second.itemId]);
    expect(c.got.some((m) => m.type === 'item' && m.itemId === 'test-object')).toBe(true);
  });
});

describe('sharing is logged before anyone sees it', () => {
  test('a share whose log row cannot be written adds no panel', async () => {
    const room = await imageRoom();
    const imageId = crypto.randomUUID();
    room.agent.shareable.set(`u1:${imageId}`, 1.5);
    await env.DB.exec('ALTER TABLE shared_items RENAME TO shared_items_away');
    try {
      send(room.a.ws, { type: 'image-share', imageId, ...pose });
      await settle();
    } finally {
      await env.DB.exec('ALTER TABLE shared_items_away RENAME TO shared_items');
    }
    expect(panels(room.b.got)).toEqual([]);
  });

  test('a share answered after everyone left leaves no panel for the next session', async () => {
    const room = await imageRoom();
    const imageId = crypto.randomUUID();
    room.agent.shareable.set(`u1:${imageId}`, 1.5);
    let answer = () => {};
    room.agent.hold = new Promise<void>((resolve) => {
      answer = resolve;
    });
    send(room.a.ws, { type: 'image-share', imageId, ...pose });
    await settle();
    room.a.ws.close(1000, 'bye');
    room.b.ws.close(1000, 'bye');
    await settle();
    answer();
    await settle();
    const c = await join(room.id, 'u3', '三人目');
    expect(panels(c.got)).toEqual([]);
  });
});

describe('moving and deleting panels (spec 0011)', () => {
  test('anyone can grab, move and release a panel; one holder at a time', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.b.ws, { type: 'grab', itemId });
    await settle();
    send(room.a.ws, { type: 'grab', itemId });
    await settle();
    expect(panels(room.a.got)[0]).toMatchObject({ heldBy: room.b.connectionId });
    send(room.a.ws, { type: 'move', itemId, ...moved });
    await settle();
    expect(panels(room.a.got)[0]).toMatchObject({ position: pose.position });
    send(room.b.ws, { type: 'move', itemId, ...moved });
    send(room.b.ws, { type: 'release', itemId, ...moved });
    await settle();
    expect(panels(room.a.got)[0]).toMatchObject({ ...moved, heldBy: null });
  });

  test('the holder resizes a panel by moving it with a width; others cannot', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.b.ws, { type: 'move', itemId, ...moved, width: 1 });
    await settle();
    expect(panels(room.a.got)[0]).toMatchObject({ content: { width: 0.6 } });
    send(room.a.ws, { type: 'grab', itemId });
    send(room.a.ws, { type: 'move', itemId, ...moved, width: 0.9 });
    await settle();
    expect(panels(room.b.got)[0]).toMatchObject({ ...moved, content: { width: 0.9 } });
    send(room.a.ws, { type: 'move', itemId, ...pose });
    send(room.a.ws, { type: 'release', itemId, ...pose, width: 0.4 });
    await settle();
    expect(panels(room.b.got)[0]).toMatchObject({ ...pose, heldBy: null, content: { width: 0.4 } });
  });

  test('a width sent with the cube changes nothing about it', async () => {
    const room = await imageRoom();
    send(room.a.ws, { type: 'grab', itemId: 'test-object' });
    send(room.a.ws, { type: 'move', itemId: 'test-object', ...moved, width: 0.9 });
    await settle();
    const cube = room.b.got.filter((m) => m.type === 'item' && m.itemId === 'test-object').at(-1);
    expect(cube).toMatchObject({ ...moved, content: { kind: 'cube' } });
  });

  test('anyone can delete a panel: it goes for everyone, with who deleted it, and is logged', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.b.ws, { type: 'item-delete', itemId });
    await settle();
    expect(panels(room.a.got)).toEqual([]);
    expect(room.a.got.filter((m) => m.type === 'item-removed')).toEqual([
      { type: 'item-removed', itemId, by: '瀬戸崎' },
    ]);
    expect((await shares(room.id))[0]).toMatchObject({
      deleted_by: 'u2',
      deleted_at: expect.any(Number),
    });
  });

  test('delete wins over a held panel; later moves are ignored', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.a.ws, { type: 'grab', itemId });
    await settle();
    send(room.b.ws, { type: 'item-delete', itemId });
    await settle();
    send(room.a.ws, { type: 'move', itemId, ...moved });
    send(room.a.ws, { type: 'release', itemId, ...moved });
    await settle();
    expect(panels(room.b.got)).toEqual([]);
  });

  test('deleting a panel that is gone does nothing', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.b.ws, { type: 'item-delete', itemId });
    send(room.a.ws, { type: 'item-delete', itemId });
    await settle();
    expect(room.a.got.filter((m) => m.type === 'item-removed')).toHaveLength(1);
    expect((await shares(room.id))[0]).toMatchObject({ deleted_by: 'u2' });
  });

  test('item-delete of the cube is ignored', async () => {
    const room = await imageRoom();
    send(room.a.ws, { type: 'item-delete', itemId: 'test-object' });
    await settle();
    expect(room.b.got.filter((m) => m.type === 'item-removed')).toEqual([]);
    expect(room.a.ws.readyState).toBe(WebSocket.OPEN);
  });

  test('the room empties: panels are gone for the next join; the log stays', async () => {
    const room = await imageRoom();
    await share(room);
    room.a.ws.close(1000, 'bye');
    room.b.ws.close(1000, 'bye');
    await settle();
    const c = await join(room.id, 'u3', '三人目');
    expect(panels(c.got)).toEqual([]);
    expect(await shares(room.id)).toHaveLength(1);
  });

  test('a holder who leaves lets go of the panel where it was', async () => {
    const room = await imageRoom();
    const { itemId } = await share(room);
    send(room.a.ws, { type: 'grab', itemId });
    send(room.a.ws, { type: 'move', itemId, ...moved });
    await settle();
    room.a.ws.close(1000, 'bye');
    await settle();
    expect(panels(room.b.got)[0]).toMatchObject({ ...moved, heldBy: null });
  });
});

test('a cube stored before items had content still reaches clients as the cube', async () => {
  const id = crypto.randomUUID();
  const stub = exports.Room.getByName(id);
  await runInDurableObject(stub, async (_room, state) => {
    await state.storage.put('test-object', {
      itemId: 'test-object',
      position: [0.5, 1, -1],
      quaternion: [0, 0, 0, 1],
      heldBy: null,
    });
  });
  const a = await join(id, 'u1', '上原');
  expect(a.got.find((m) => m.type === 'item' && m.itemId === 'test-object')).toMatchObject({
    position: [0.5, 1, -1],
    content: { kind: 'cube' },
  });
});

test('a panel stored before panels had a width reaches clients at the first width', async () => {
  const id = crypto.randomUUID();
  const stub = exports.Room.getByName(id);
  const itemId = crypto.randomUUID();
  await runInDurableObject(stub, async (_room, state) => {
    await state.storage.put('panels', [
      {
        itemId,
        ...pose,
        heldBy: null,
        content: { kind: 'image', imageId: crypto.randomUUID(), aspect: 1.5, sharedBy: 'A' },
      },
    ]);
  });
  const a = await join(id, 'u1', '上原');
  expect(a.got.find((m) => m.type === 'item' && m.itemId === itemId)).toMatchObject({
    content: { kind: 'image', width: 0.6 },
  });
});
