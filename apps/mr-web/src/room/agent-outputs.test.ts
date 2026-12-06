import { expect, test } from 'vite-plus/test';
import type { AgentOutputMessage } from '@moxia/protocol';

type SummaryMessage = Extract<AgentOutputMessage, { kind: 'summary' }>;
import { AgentOutputs } from './agent-outputs';

const output = (over: Partial<SummaryMessage> = {}): SummaryMessage => ({
  type: 'agent-output',
  requestId: 'r1',
  kind: 'summary',
  status: 'streaming',
  text: 'partial',
  ...over,
});

test('starts empty and idle', () => {
  const outputs = new AgentOutputs();
  expect(outputs.latest).toBeNull();
  expect(outputs.busy).toBe(false);
});

test('begin makes it busy until the request is done', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  expect(outputs.busy).toBe(true);
  outputs.apply(output());
  expect(outputs.latest?.text).toBe('partial');
  expect(outputs.busy).toBe(true);
  outputs.apply(output({ status: 'done', text: 'whole' }));
  expect(outputs.latest).toEqual({
    requestId: 'r1',
    kind: 'summary',
    status: 'done',
    text: 'whole',
  });
  expect(outputs.busy).toBe(false);
});

test('an output for another request is ignored', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ requestId: 'r2', status: 'done', text: 'other' }));
  expect(outputs.latest).toBeNull();
  expect(outputs.busy).toBe(true);
});

test('an error keeps the text and clears busy', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ text: 'so far' }));
  outputs.apply(output({ status: 'error', text: 'so far' }));
  expect(outputs.latest?.status).toBe('error');
  expect(outputs.latest?.text).toBe('so far');
  expect(outputs.busy).toBe(false);
});

test('a new request replaces the latest one', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ status: 'done', text: 'first' }));
  outputs.begin('r2');
  expect(outputs.latest).toBeNull();
  outputs.apply(output({ requestId: 'r1', text: 'late' }));
  expect(outputs.latest).toBeNull();
  expect(outputs.busy).toBe(true);
});

test('expire ends the request in flight as an error, keeping its text so far', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ text: 'so far' }));
  expect(outputs.expire('r1')).toBe(true);
  expect(outputs.latest).toEqual({
    requestId: 'r1',
    kind: 'summary',
    status: 'error',
    text: 'so far',
  });
  expect(outputs.busy).toBe(false);
});

test('expire before any output fails the request with no text', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  expect(outputs.expire('r1')).toBe(true);
  expect(outputs.latest).toEqual({ requestId: 'r1', kind: 'summary', status: 'error', text: '' });
});

test('expire does nothing for a request that ended or was replaced', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ status: 'done', text: 'whole' }));
  expect(outputs.expire('r1')).toBe(false);
  expect(outputs.latest?.status).toBe('done');
  outputs.begin('r2');
  expect(outputs.expire('r1')).toBe(false);
  expect(outputs.busy).toBe(true);
});

test('an output after the request ended is ignored, so it cannot make it busy again', () => {
  const outputs = new AgentOutputs();
  outputs.begin('r1');
  outputs.apply(output({ status: 'done', text: 'whole' }));
  outputs.apply(output({ status: 'streaming', text: 'late' }));
  expect(outputs.latest?.text).toBe('whole');
  expect(outputs.busy).toBe(false);
  outputs.begin('r2');
  outputs.expire('r2');
  outputs.apply(output({ requestId: 'r2', status: 'done', text: 'too late' }));
  expect(outputs.latest).toMatchObject({ status: 'error', text: '' });
});
