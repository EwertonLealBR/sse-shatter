import assert from 'node:assert/strict';
import test from 'node:test';
import { probeCompletion } from '../examples/completion.mjs';
import parse from '../examples/streaming.mjs';

async function events(response, sizes) {
  const chunks = [];
  for await (const chunk of response.body) chunks.push(chunk);
  sizes?.push(chunks.length);
  if (chunks.length > 1) {
    assert.equal(chunks[0].at(-1), 0xc3);
    assert.equal(chunks[1][0], 0xa7);
  }
  return parse(chunks).map(data => JSON.parse(data));
}

// Reader for just these synthetic bridge events. An error takes precedence.
function outcome(items) {
  const text = items[0].delta.text;
  const error = items.find(item => item.type === 'error');
  if (error) return { text, status: 'failed', errorType: error.error.type };
  const delta = items.at(-2);
  const complete = delta?.type === 'message_delta' && delta.delta.stop_reason === 'end_turn' &&
    items.at(-1).type === 'message_stop';
  return { text, status: complete ? 'complete' : 'interrupted' };
}

test('a fresh response for each ending, whole and split inside ç', async () => {
  const seen = new Set();
  const sizes = [];
  const result = await probeCompletion(async response => {
    seen.add(response);
    assert.equal(response.headers.get('content-type'), 'text/event-stream');
    return outcome(await events(response, sizes));
  });
  assert.equal(seen.size, 6);
  assert.deepEqual(sizes, [1, 3, 1, 3, 1, 3]);
  assert.deepEqual(result, { ok: true, failures: [] });
});

test('checking only the last event hides the error even with the right text', async () => {
  const result = await probeCompletion(async response => {
    const items = await events(response);
    const status = items.at(-1).type === 'message_stop' ? 'complete' : 'interrupted';
    return { text: items[0].delta.text, status };
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.failures, [
    { ending: 'failed', plan: 'whole', reason: 'status' },
    { ending: 'failed', plan: 'utf8', reason: 'status' },
  ]);
});

test('reporting failure is not enough if the reader drops the error type', async () => {
  const result = await probeCompletion(async response => {
    const { text, status } = outcome(await events(response));
    return { text, status };
  });
  assert.deepEqual(result.failures, [
    { ending: 'failed', plan: 'whole', reason: 'error-type' },
    { ending: 'failed', plan: 'utf8', reason: 'error-type' },
  ]);
});
