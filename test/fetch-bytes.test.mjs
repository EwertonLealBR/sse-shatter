import assert from 'node:assert/strict';
import test from 'node:test';
import { probe } from 'sse-shatter/probes';
import { probeJsonLines } from 'sse-shatter/json-lines';
import { probeCompletion } from '../examples/completion.mjs';
import parse from '../examples/streaming.mjs';

async function reads(response, capacity = 4096) {
  const reader = response.body.getReader({ mode: 'byob' });
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read(new Uint8Array(capacity));
      if (done) return chunks;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function text(chunks) {
  return parse(chunks).filter(data => data !== '[DONE]')
    .map(data => JSON.parse(data).choices[0].delta.content).join('');
}

test('a large BYOB buffer cannot hide the provider split under test', async () => {
  const layouts = [];
  const result = await probe(async response => {
    const chunks = await reads(response);
    layouts.push(chunks.map(chunk => chunk.length));
    return text(chunks);
  });
  assert.deepEqual(result, { ok: true, cuts: 134, failed: 0 });
  assert.deepEqual(layouts[0], [135]);
  for (let i = 1; i < 135; i++) assert.deepEqual(layouts[i], [i, 135 - i]);
});

test('independent BYOB decoding still fails at each split accent', async () => {
  const result = await probe(async response => {
    const chunks = await reads(response);
    const damaged = chunks.map(chunk => new TextDecoder().decode(chunk)).join('');
    return text([new TextEncoder().encode(damaged)]);
  });
  assert.equal(result.reason, 'text-mismatch');
  assert.equal(result.failed, 3);
});

test('a small BYOB buffer can subdivide the JSON layouts and reach EOF', async () => {
  const result = await probeJsonLines(async response =>
    parse(await reads(response, 3)).map(data => JSON.parse(data)));
  assert.deepEqual(result, { ok: true, checked: 230, failures: [] });
});

test('the bridge completion example also accepts BYOB reads', async () => {
  const result = await probeCompletion(async response => {
    const events = parse(await reads(response)).map(data => JSON.parse(data));
    const text = events[0].delta.text;
    const error = events.find(e => e.type === 'error');
    if (error) return { text, status: 'failed', errorType: error.error.type };
    return { text, status: events.at(-1).type === 'message_stop' ? 'complete' : 'interrupted' };
  });
  assert.deepEqual(result, { ok: true, failures: [] });
});
