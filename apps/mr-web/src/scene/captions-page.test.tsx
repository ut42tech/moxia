import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { CaptionsPage } from './captions-page';

afterEach(cleanup);

describe('CaptionsPage', () => {
  test('each person’s latest caption with their name', () => {
    render(
      <CaptionsPage
        captions={[
          { name: 'A', text: 'こんにちは', final: true },
          { name: 'B', text: 'どうも', final: false },
        ]}
      />,
    );
    expect(screen.getByText('A')).toBeDefined();
    expect(screen.getByText('こんにちは')).toBeDefined();
    expect(screen.getByText('どうも').hasAttribute('data-caption-text')).toBe(true);
  });

  test('a line while nobody is speaking', () => {
    render(<CaptionsPage captions={[]} />);
    expect(screen.getByText('いま話している人はいません')).toBeDefined();
  });
});
