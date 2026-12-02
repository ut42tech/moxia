/**
 * THROWAWAY: shows whether mr-web reaches every service and who is in the room, so the
 * wiring can be checked in a headset browser. Replaced by spec 0001's UI.
 */
import type { RoomSummary } from '@moxia/protocol';
import { roomLabel } from '../room/room-label';
import { RoomConnection } from '../room/room-connection';
import { serviceUrls } from '../service-urls';

type Line = { label: string; result: Promise<string> };

async function health(url: string): Promise<string> {
  const res = await fetch(url);
  return JSON.stringify(await res.json());
}

/** `token` is the session's bearer token; the room is joined with a ticket for it. */
export function showWiring(token: string | null, room: RoomSummary): void {
  const urls = serviceUrls(location, import.meta.env);
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;top:8px;left:8px;z-index:10;margin:0;padding:8px;font:12px monospace;background:#000c;color:#fff;max-width:90vw;white-space:pre-wrap';
  document.body.append(box);

  let participants = '…';
  const connection =
    token === null ? null : new RoomConnection({ api: urls.api, token, roomId: room.id });
  connection?.onParticipants((list) => {
    participants = list.map((p) => p.name).join(', ');
    render();
  });
  connection?.onClosed((code) => {
    participants = `disconnected (${code})`;
    render();
  });

  const lines: Line[] = [
    { label: 'api /health', result: health(`${urls.api}/health`) },
    { label: 'auth /api/health', result: health(`${urls.auth}/api/health`) },
    {
      label: 'room hello',
      result:
        connection === null
          ? Promise.reject(new Error('not signed in'))
          : connection.connect().then(() => `welcome from room ${room.id}`),
    },
  ];
  const text = lines.map((line) => `… ${line.label}`);
  function render() {
    box.textContent = [`room: ${roomLabel(room)}`, ...text, `participants: ${participants}`].join(
      '\n',
    );
  }
  render();
  lines.forEach((line, i) => {
    line.result
      .then(
        (ok) => (text[i] = `✓ ${line.label}: ${ok}`),
        (err: unknown) => (text[i] = `✗ ${line.label}: ${String(err)}`),
      )
      .finally(render);
  });
}
