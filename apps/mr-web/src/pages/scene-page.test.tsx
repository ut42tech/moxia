import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { AgentOutputs } from '../room/agent-outputs';
import { MixedRealityEntry } from '../scene/mixed-reality-entry';
import { SummaryControl, type SceneControls } from '../scene/scene-controls';
import { ScenePage } from './scene-page';
import { Gallery } from '../room/gallery';
import { Panels } from '../room/panels';
import { ImagesControl } from '../scene/images-control';

afterEach(cleanup);

const entry = (supported = true, launch = () => {}) => new MixedRealityEntry(supported, launch);

/** A room link's summary side: `requestSummary` begins a request, as the real one does. */
function fakeLink() {
  const listeners = new Set<() => void>();
  const outputs = new AgentOutputs();
  const link = {
    outputs,
    requestSummary: vi.fn(() => {
      if (outputs.busy) return false;
      outputs.begin('q1');
      changed();
      return true;
    }),
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const changed = () => listeners.forEach((listener) => listener());
  return { link, changed };
}

/** Images with nothing in them, for pages that do not look at them. */
const idleImages = () =>
  new ImagesControl(
    {
      gallery: new Gallery({ roomId: 'r', roomTitle: null }),
      panels: new Panels(),
      requestImage: () => false,
      shareImage: () => {},
      deletePanel: () => {},
      freshHeads: () => new Map(),
      onChange: () => () => {},
    },
    { page: async () => ({ images: [], next: null }), image: async () => new Blob() },
    () => null,
  );

const controls = (
  scene = entry(),
  link = fakeLink().link,
  needsFlag = () => false,
): SceneControls => ({
  entry: scene,
  summary: new SummaryControl(link, needsFlag),
  images: idleImages(),
});

describe('ScenePage', () => {
  // Starting the IWSDK World twice is not safe; StrictMode runs effects twice.
  test('starts the scene once', () => {
    const start = vi.fn(async (_container: HTMLDivElement) => controls());
    const page = (
      <StrictMode>
        <ScenePage start={start} onLeave={() => {}} />
      </StrictMode>
    );
    const { rerender } = render(page);
    rerender(page);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]?.[0]).toBeInstanceOf(HTMLDivElement);
  });

  test('ルーム一覧へ leaves the scene', async () => {
    const onLeave = vi.fn();
    render(<ScenePage start={async () => controls()} onLeave={onLeave} />);
    await userEvent.click(screen.getByRole('button', { name: 'ルーム一覧へ' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  test('MRに入る enters mixed reality, and shows again after the session ends', async () => {
    const launch = vi.fn();
    const scene = entry(true, launch);
    render(<ScenePage start={async () => controls(scene)} onLeave={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'MRに入る' }));
    expect(launch).toHaveBeenCalledTimes(1);
    act(() => scene.setActive(true));
    expect(screen.queryByRole('button', { name: 'MRに入る' })).toBeNull();
    act(() => scene.setActive(false));
    expect(await screen.findByRole('button', { name: 'MRに入る' })).toBeDefined();
  });

  test('says so where mixed reality is not supported', async () => {
    render(<ScenePage start={async () => controls(entry(false))} onLeave={() => {}} />);
    expect(await screen.findByText('このブラウザではMRに入れません')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'MRに入る' })).toBeNull();
  });

  test('要約 asks for a summary and is disabled while it is written (spec 0009)', async () => {
    const { link, changed } = fakeLink();
    render(<ScenePage start={async () => controls(entry(), link)} onLeave={() => {}} />);
    const button = (await screen.findByRole('button', { name: '要約' })) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await userEvent.click(button);
    expect(link.requestSummary).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    act(() => {
      link.outputs.apply({
        type: 'agent-output',
        requestId: 'q1',
        kind: 'summary',
        status: 'done',
        text: 'まとめ',
      });
      changed();
    });
    expect(button.disabled).toBe(false);
  });

  test('要約 is offered also where mixed reality is not supported (desktop)', async () => {
    render(<ScenePage start={async () => controls(entry(false))} onLeave={() => {}} />);
    expect(await screen.findByRole('button', { name: '要約' })).toBeDefined();
  });

  test('a session without html-in-canvas: 要約 is disabled and the page says why', async () => {
    let missing = false;
    const { link, changed } = fakeLink();
    render(
      <ScenePage start={async () => controls(entry(), link, () => missing)} onLeave={() => {}} />,
    );
    const button = (await screen.findByRole('button', { name: '要約' })) as HTMLButtonElement;
    const notice = '要約には Quest Browser の WebXR experiments フラグが必要です';
    expect(screen.queryByText(notice)).toBeNull();
    act(() => {
      missing = true;
      changed();
    });
    // The store subscribes in an effect, which may run after the button appears; when it
    // subscribes late, React re-reads the store and renders the notice a moment later.
    expect(await screen.findByText(notice)).toBeDefined();
    expect(button.disabled).toBe(true);
  });
});
