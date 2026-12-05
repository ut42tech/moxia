import type { AgentOutput } from '@moxia/protocol';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { SummaryView } from './summary-view';

afterEach(cleanup);

const output = (status: AgentOutput['status'], text: string): AgentOutput => ({
  requestId: 'r1',
  kind: 'summary',
  status,
  text,
});

describe('SummaryView', () => {
  test('a heading, and the streaming line while the summary is written', () => {
    render(<SummaryView output={output('streaming', '今は')} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: '要約' })).toBeDefined();
    expect(screen.getByText('まとめています…')).toBeDefined();
    expect(screen.getByText('今は')).toBeDefined();
  });

  test('the text keeps its line breaks, in a scrolling area, without a status line when done', () => {
    render(<SummaryView output={output('done', '一行目\n二行目')} onClose={() => {}} />);
    const text = screen.getByText(/一行目/);
    expect(text.textContent).toBe('一行目\n二行目');
    expect(text.className).toContain('whitespace-pre-wrap');
    expect(text.className).toContain('overflow-y-auto');
    expect(text.hasAttribute('data-summary-text')).toBe(true);
    expect(screen.queryByText('まとめています…')).toBeNull();
    expect(screen.queryByText('要約できませんでした')).toBeNull();
  });

  test('says so when the summary failed', () => {
    render(<SummaryView output={output('error', '')} onClose={() => {}} />);
    expect(screen.getByText('要約できませんでした')).toBeDefined();
  });

  test('before the first output it says the summary is being written', () => {
    render(<SummaryView output={null} onClose={() => {}} />);
    expect(screen.getByText('まとめています…')).toBeDefined();
  });

  test('閉じる calls onClose', async () => {
    const onClose = vi.fn();
    render(<SummaryView output={output('done', 'x')} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
