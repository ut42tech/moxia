/**
 * THROWAWAY: shows whether mr-web reaches every service, so the scaffold can be checked in
 * a headset browser. Replaced by spec 0001's UI.
 */
import { parseServerMessage, PROTOCOL_VERSION } from '@moxia/protocol';
import { serviceUrls } from '../service-urls';

type Line = { label: string; result: Promise<string> };

async function health(url: string): Promise<string> {
  const res = await fetch(url);
  return JSON.stringify(await res.json());
}

function handshake(api: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${api.replace(/^http/, 'ws')}/rooms/wiring/connect`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION }));
    ws.onmessage = (e) => {
      const msg = parseServerMessage(String(e.data));
      ws.close();
      if (msg?.type === 'welcome') resolve(`welcome from room ${msg.roomId}`);
      else reject(new Error(`unexpected: ${String(e.data)}`));
    };
    ws.onerror = () => reject(new Error('WebSocket error'));
  });
}

export function showWiring(): void {
  const urls = serviceUrls(location, import.meta.env);
  const lines: Line[] = [
    { label: 'api /health', result: health(`${urls.api}/health`) },
    { label: 'auth /api/health', result: health(`${urls.auth}/api/health`) },
    { label: 'room hello', result: handshake(urls.api) },
  ];

  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;top:8px;left:8px;z-index:10;margin:0;padding:8px;font:12px monospace;background:#000c;color:#fff;max-width:90vw;white-space:pre-wrap';
  document.body.append(box);
  const text = lines.map((line) => `… ${line.label}`);
  box.textContent = text.join('\n');
  lines.forEach((line, i) => {
    line.result
      .then(
        (ok) => (text[i] = `✓ ${line.label}: ${ok}`),
        (err: unknown) => (text[i] = `✗ ${line.label}: ${String(err)}`),
      )
      .finally(() => (box.textContent = text.join('\n')));
  });
}
