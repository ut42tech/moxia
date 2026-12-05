import type { AgentOutput } from '@moxia/protocol';
import { describe, expect, test } from 'vite-plus/test';
import { SummaryContent } from './summary-content';

const output = (text: string): AgentOutput => ({
  requestId: 'r1',
  kind: 'summary',
  status: 'streaming',
  text,
});

describe('SummaryContent', () => {
  test('the first state renders', () => {
    expect(new SummaryContent().next({ shown: false, output: null })).toEqual({
      shown: false,
      output: null,
    });
  });

  test('null while neither the output nor showing changed (heads, captions)', () => {
    const content = new SummaryContent();
    const latest = output('今は');
    content.next({ shown: true, output: latest });
    expect(content.next({ shown: true, output: latest })).toBeNull();
  });

  test('each new output renders, even with the same text', () => {
    const content = new SummaryContent();
    content.next({ shown: true, output: output('今は') });
    const next = output('今は');
    expect(content.next({ shown: true, output: next })).toEqual({ shown: true, output: next });
  });

  test('showing and hiding render', () => {
    const content = new SummaryContent();
    const latest = output('今は');
    content.next({ shown: true, output: latest });
    expect(content.next({ shown: false, output: latest })).toEqual({ shown: false, output: null });
    expect(content.next({ shown: true, output: latest })).toEqual({ shown: true, output: latest });
  });

  test('while hidden a new output renders nothing: a hidden panel draws no output', () => {
    const content = new SummaryContent();
    content.next({ shown: false, output: null });
    expect(content.next({ shown: false, output: output('今は') })).toBeNull();
  });
});
