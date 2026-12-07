import { describe, expect, test, vi } from 'vite-plus/test';
import type { HtmlCanvasHost } from '../html-panel';

const created = vi.hoisted(() => ({
  options: [] as { beforeFirstPaint?: (t: string) => Promise<void> }[],
}));
vi.mock('../html-panel', () => ({
  HtmlContent: class {
    constructor(_host: unknown, _renderer: unknown, options: (typeof created.options)[number]) {
      created.options.push(options);
    }
  },
}));
import { htmlPanelAccess } from './html-panel-access';

type Renderer = Parameters<typeof htmlPanelAccess>[1];

const session = (features: string[]) => ({ enabledFeatures: features }) as unknown as XRSession;
const access = (supported: boolean, current: XRSession | null) =>
  htmlPanelAccess(
    { supported } as HtmlCanvasHost,
    { xr: { getSession: () => current } } as unknown as Renderer,
  );

describe('sessionGranted', () => {
  test('true outside a session, whatever the browser can draw', () => {
    expect(access(false, null).sessionGranted()).toBe(true);
    expect(access(true, null).sessionGranted()).toBe(true);
  });

  test('in a session, whether it was granted html-in-canvas', () => {
    expect(access(true, session(['local', 'html-in-canvas'])).sessionGranted()).toBe(true);
    expect(access(true, session(['local'])).sessionGranted()).toBe(false);
  });
});

describe('supportedInSession', () => {
  test('needs both the browser’s drawing and the session’s grant', () => {
    expect(access(true, null).supportedInSession()).toBe(true);
    expect(access(false, null).supportedInSession()).toBe(false);
    expect(access(true, session(['html-in-canvas'])).supportedInSession()).toBe(true);
    expect(access(true, session([])).supportedInSession()).toBe(false);
    expect(access(false, session(['html-in-canvas'])).supportedInSession()).toBe(false);
  });
});

describe('create', () => {
  test('the first upload waits for LINE Seed JP, loaded for the panel’s text', async () => {
    const load = vi.fn(() => Promise.resolve([]));
    vi.stubGlobal('document', { fonts: { load } });
    access(true, null).create();
    await created.options[0]?.beforeFirstPaint?.('要約');
    expect(load).toHaveBeenCalledWith('400 16px "LINE Seed JP"', '要約');
    expect(load).toHaveBeenCalledWith('700 16px "LINE Seed JP"', '要約');
    vi.unstubAllGlobals();
  });
});
