import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { MixedRealityEntry } from '../scene/mixed-reality-entry';
import { ScenePage } from './scene-page';

afterEach(cleanup);

const entry = (supported = true, launch = () => {}) => new MixedRealityEntry(supported, launch);

describe('ScenePage', () => {
  // Starting the IWSDK World twice is not safe; StrictMode runs effects twice.
  test('starts the scene once', () => {
    const start = vi.fn(async (_container: HTMLDivElement) => entry());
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
    render(<ScenePage start={async () => entry()} onLeave={onLeave} />);
    await userEvent.click(screen.getByRole('button', { name: 'ルーム一覧へ' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  test('MRに入る enters mixed reality, and shows again after the session ends', async () => {
    const launch = vi.fn();
    const scene = entry(true, launch);
    render(<ScenePage start={async () => scene} onLeave={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'MRに入る' }));
    expect(launch).toHaveBeenCalledTimes(1);
    act(() => scene.setActive(true));
    expect(screen.queryByRole('button', { name: 'MRに入る' })).toBeNull();
    act(() => scene.setActive(false));
    expect(await screen.findByRole('button', { name: 'MRに入る' })).toBeDefined();
  });

  test('says so where mixed reality is not supported', async () => {
    render(<ScenePage start={async () => entry(false)} onLeave={() => {}} />);
    expect(await screen.findByText('このブラウザではMRに入れません')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'MRに入る' })).toBeNull();
  });
});
