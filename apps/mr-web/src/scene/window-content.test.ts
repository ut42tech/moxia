import type { SummaryOutput } from '@moxia/protocol';
import { describe, expect, test } from 'vite-plus/test';
import { WindowContent, type CaptionLine } from './window-content';

const output = (text: string): SummaryOutput => ({
  requestId: 'r1',
  kind: 'summary',
  status: 'streaming',
  text,
});
const line = (name: string, text: string): CaptionLine => ({ name, text, final: false });

describe('WindowContent', () => {
  test('the first state renders', () => {
    expect(
      new WindowContent().next({
        shown: false,
        page: 'summary',
        output: null,
        pending: false,
        captions: [],
      }),
    ).toEqual({ kind: 'none' });
  });

  test('the summary page renders each new output, even with the same text', () => {
    const content = new WindowContent();
    const first = output('今は');
    expect(
      content.next({ shown: true, page: 'summary', output: first, pending: false, captions: [] }),
    ).toEqual({
      kind: 'summary',
      output: first,
      pending: false,
    });
    expect(
      content.next({ shown: true, page: 'summary', output: first, pending: false, captions: [] }),
    ).toBeNull();
    const next = output('今は');
    expect(
      content.next({ shown: true, page: 'summary', output: next, pending: false, captions: [] }),
    ).toEqual({
      kind: 'summary',
      output: next,
      pending: false,
    });
  });

  test('the summary page renders again when a request becomes pending, with no output yet', () => {
    const content = new WindowContent();
    const idle = { shown: true, page: 'summary' as const, output: null, captions: [] };
    content.next({ ...idle, pending: false });
    expect(content.next({ ...idle, pending: false })).toBeNull();
    expect(content.next({ ...idle, pending: true })).toEqual({
      kind: 'summary',
      output: null,
      pending: true,
    });
    expect(content.next({ ...idle, pending: true })).toBeNull();
  });

  test('the summary page ignores captions, and the captions page ignores outputs', () => {
    const content = new WindowContent();
    const latest = output('今は');
    content.next({ shown: true, page: 'summary', output: latest, pending: false, captions: [] });
    expect(
      content.next({
        shown: true,
        page: 'summary',
        output: latest,
        pending: false,
        captions: [line('A', 'あ')],
      }),
    ).toBeNull();
    content.next({
      shown: true,
      page: 'captions',
      output: latest,
      pending: false,
      captions: [line('A', 'あ')],
    });
    expect(
      content.next({
        shown: true,
        page: 'captions',
        output: output('別'),
        pending: false,
        captions: [line('A', 'あ')],
      }),
    ).toBeNull();
  });

  test('the captions page renders when the captions change by value, not by identity', () => {
    const content = new WindowContent();
    const state = (captions: CaptionLine[]) => ({
      shown: true,
      page: 'captions' as const,
      output: null,
      pending: false,
      captions,
    });
    expect(content.next(state([line('A', 'あ')]))).toEqual({
      kind: 'captions',
      captions: [line('A', 'あ')],
    });
    expect(content.next(state([line('A', 'あ')]))).toBeNull();
    expect(content.next(state([line('A', 'あい')]))).toEqual({
      kind: 'captions',
      captions: [line('A', 'あい')],
    });
  });

  test('the status page and a hidden window draw no HTML', () => {
    const content = new WindowContent();
    content.next({
      shown: true,
      page: 'summary',
      output: output('今は'),
      pending: false,
      captions: [],
    });
    expect(
      content.next({ shown: true, page: 'status', output: null, pending: false, captions: [] }),
    ).toEqual({
      kind: 'none',
    });
    expect(
      content.next({ shown: false, page: 'summary', output: null, pending: false, captions: [] }),
    ).toBeNull();
  });
});

describe('the Images page (spec 0011)', () => {
  test('draws no HTML: the gallery is UIKit', () => {
    expect(
      new WindowContent().next({
        shown: true,
        page: 'images',
        output: null,
        pending: false,
        captions: [],
      }),
    ).toEqual({ kind: 'none' });
  });
});
