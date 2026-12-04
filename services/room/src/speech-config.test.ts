import { describe, expect, test, vi } from 'vite-plus/test';
import { deepgramLive, SPEECH, speechTranscriber } from './speech-config';

type Call = { url: URL; init: RequestInit | undefined };

function recordingFetch(calls: Call[], response: () => Response | { webSocket: object }) {
  return ((url: URL, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(response());
  }) as unknown as typeof fetch;
}

/** An upgraded response; its socket does nothing. */
const accepted = () => ({
  webSocket: { accept() {}, addEventListener() {}, send() {}, close() {} },
});

describe('deepgramLive', () => {
  test("opens Deepgram's listen endpoint with the session's params and the key", async () => {
    const calls: Call[] = [];
    const ai = deepgramLive('key-1', recordingFetch(calls, accepted));
    await ai.run(
      '@cf/deepgram/nova-3',
      { encoding: 'linear16', language: 'ja', keyterm: ['A', 'B'] },
      { websocket: true },
    );
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url.origin + url.pathname).toBe('https://api.deepgram.com/v1/listen');
    expect(url.searchParams.get('model')).toBe('nova-3');
    expect(url.searchParams.get('encoding')).toBe('linear16');
    expect(url.searchParams.get('language')).toBe('ja');
    expect(url.searchParams.getAll('keyterm')).toEqual(['A', 'B']);
    expect(url.searchParams.get('mip_opt_out')).toBe('true');
    expect(init?.headers).toEqual({ Upgrade: 'websocket', Authorization: 'Token key-1' });
  });

  test('refuses a model other than Nova-3', async () => {
    const ai = deepgramLive('k', recordingFetch([], accepted));
    await expect(ai.run('@cf/deepgram/flux', {}, { websocket: true })).rejects.toThrow('flux');
  });

  test('logs why an upgrade was refused and still returns the response', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = () =>
      new Response('{"err_code":"INVALID_AUTH"}', {
        status: 401,
        headers: { 'dg-error': 'Invalid credentials.' },
      });
    const result = await deepgramLive('bad', recordingFetch([], refused)).run(
      '@cf/deepgram/nova-3',
      {},
      { websocket: true },
    );
    expect((result as Response).status).toBe(401);
    expect(error).toHaveBeenCalledWith(
      'speech upgrade refused',
      401,
      'Invalid credentials.',
      '{"err_code":"INVALID_AUTH"}',
    );
    error.mockRestore();
  });
});

describe('speechTranscriber', () => {
  test('opens each session on Deepgram with the configured language', async () => {
    const calls: Call[] = [];
    vi.stubGlobal('fetch', recordingFetch(calls, accepted));
    const session = speechTranscriber('key-2').createSession({});
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url.searchParams.get('language')).toBe(SPEECH.language);
    expect(calls[0]!.url.searchParams.get('endpointing')).toBe(String(SPEECH.endpointingMs));
    session.close();
    vi.unstubAllGlobals();
  });
});
