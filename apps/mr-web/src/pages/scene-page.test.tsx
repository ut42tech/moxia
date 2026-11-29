import { cleanup, render } from '@testing-library/react';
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
        <ScenePage start={start} />
      </StrictMode>
    );
    const { rerender } = render(page);
    rerender(page);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]?.[0]).toBeInstanceOf(HTMLDivElement);
  });
});
