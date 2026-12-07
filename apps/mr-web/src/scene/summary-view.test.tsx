import type { SummaryOutput } from '@moxia/protocol';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { SummaryView } from './summary-view';

afterEach(cleanup);

const output = (status: SummaryOutput['status'], text: string): SummaryOutput => ({
  requestId: 'r1',
  kind: 'summary',
  status,
  text,
});

describe('SummaryView', () => {
  test('the streaming line while the summary is written, and the text so far', () => {
    render(<SummaryView output={output('streaming', '今は')} pending />);
    expect(screen.getByText('まとめています…')).toBeDefined();
    expect(screen.getByText('今は')).toBeDefined();
  });

  test('the text keeps its line breaks, at its natural height, without a status line when done', () => {
    render(<SummaryView output={output('done', '一行目\n二行目')} pending={false} />);
    const text = screen.getByText(/一行目/);
    expect(text.textContent).toBe('一行目\n二行目');
    expect(text.className).toContain('whitespace-pre-wrap');
    // UIKit scrolls the drawn image; the HTML itself neither scrolls nor has a fixed height.
    expect(text.className).not.toContain('overflow-y-auto');
    expect(text.className).not.toMatch(/\bh-\[/);
    expect(text.hasAttribute('data-summary-text')).toBe(true);
    expect(screen.queryByText('まとめています…')).toBeNull();
  });

  test('says so when the summary failed', () => {
    render(<SummaryView output={output('error', '')} pending={false} />);
    expect(screen.getByText('要約できませんでした')).toBeDefined();
  });

  test('after a request, before the first output, it says the summary is being written', () => {
    render(<SummaryView output={null} pending />);
    expect(screen.getByText('まとめています…')).toBeDefined();
    expect(screen.queryByText(/まだ要約していません/)).toBeNull();
  });

  test('before any request it is quiet: how to ask, and nothing being written', () => {
    render(<SummaryView output={null} pending={false} />);
    expect(screen.getByText(/まだ要約していません。要約ボタンを押すと/)).toBeDefined();
    expect(screen.queryByText('まとめています…')).toBeNull();
  });

  test('no buttons: the window’s controls are UIKit (ADR 0030)', () => {
    render(<SummaryView output={output('done', 'x')} pending={false} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
