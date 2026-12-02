import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { ScenePage } from './scene-page';

afterEach(cleanup);

describe('ScenePage', () => {
  // Starting the IWSDK World twice is not safe; StrictMode runs effects twice.
  test('starts the scene once', () => {
    const start = vi.fn(async (_container: HTMLDivElement) => {});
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
    render(<ScenePage start={async () => {}} onLeave={onLeave} />);
    await userEvent.click(screen.getByRole('button', { name: 'ルーム一覧へ' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});
