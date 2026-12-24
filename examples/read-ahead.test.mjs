// Run with node --test examples/read-ahead.test.mjs. Replace oneAhead with
// your reader to check a bound of one extra pull, not an exact Node schedule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { reference } from 'sse-shatter';

async function observe(read) {
  const beforePull = [];
  const values = [];
  const encoder = new TextEncoder();
  let next = 1;
  const stream = new ReadableStream({
    pull(controller) {
      beforePull.push(values.length);
      if (next > 4) controller.close();
      else controller.enqueue(encoder.encode(`data: {"n":${next++}}\n\n`));
    },
  }, { highWaterMark: 0 });

  await read({ stream, onChunk: event => values.push(event.n) });
  assert.deepEqual(values, [1, 2, 3, 4]);
  assert.equal(beforePull.length, 5, 'consume the stream through the closing pull');
  return beforePull;
}

// At pull 3, event 1 is due. At pull 4, events 1 and 2 are due.
// The closing pull must already see the first three callbacks.
function onTime(counts) {
  return counts[2] >= 1 && counts[3] >= 2 && counts[4] >= 3;
}

// This fixture enqueues exactly one complete ASCII event per chunk.
async function oneAhead({ stream, onChunk }) {
  let pending;
  for await (const chunk of stream) {
    if (pending) onChunk(pending);
    const [event] = reference(new TextDecoder().decode(chunk));
    pending = JSON.parse(event.data);
  }
  if (pending) onChunk(pending);
}

test('a reader can hold one event while pulling the next', async () => {
  const counts = await observe(oneAhead);
  assert.ok(onTime(counts), `callbacks before each pull: ${counts}`);
});

test('the same four values delivered only after EOF are too late', async () => {
  const counts = await observe(async ({ stream, onChunk }) => {
    const text = await new Response(stream).text();
    for (const event of reference(text)) onChunk(JSON.parse(event.data));
  });
  assert.deepEqual(counts, [0, 0, 0, 0, 0]);
  assert.equal(onTime(counts), false);
});
