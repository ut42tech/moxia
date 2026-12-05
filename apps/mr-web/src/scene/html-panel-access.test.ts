import { describe, expect, test } from 'vite-plus/test';
import type { HtmlCanvasHost } from '../html-panel';
import { htmlPanelAccess } from './html-panel-access';

type Renderer = Parameters<typeof htmlPanelAccess>[1];

const session = (features: string[]) => ({ enabledFeatures: features }) as unknown as XRSession;
const access = (supported: boolean, current: XRSession | null) =>
  htmlPanelAccess(
    { supported } as HtmlCanvasHost,
    { xr: { getSession: () => current } } as unknown as Renderer,
    () => {},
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
