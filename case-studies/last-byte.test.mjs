import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../index.js';
import parse from '../examples/streaming.mjs';

// Replace this function with your reader. Did it dispatch message_stop?
// This tiny fixture has no provider error and only one text delta.
async function sawStop(response) {
  const chunks = [];
  for await (const chunk of response.body) chunks.push(chunk);
  const events = parse(chunks).map(data => JSON.parse(data));
  assert.equal(events[0].delta.text, 'ação');
  return events.some(event => event.type === 'message_stop');
}

for (const [style, eol] of [['LF', '\n'], ['CR', '\r'], ['CRLF', '\r\n']]) {
  const wire = Buffer.from([
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ação"}}',
    '',
    'event: message_stop',
    'data: {"type":"message_stop"}',
    '', '',
  ].join(eol));

  // In CRLF streams the last CR alone still terminates the blank line.
  for (let lost = 0; lost <= eol.length; ++lost) {
    const end = wire.length - lost;
    const expected = lost < eol.length;
    const cut = wire.indexOf('ç') + 1;
    const plan = lost ? 'prefix:' + end + '@split:' + cut : 'split:' + cut;
    const verdict = expected ? 'dispatched' : 'interrupted';
    const edit = lost ? `minus ${lost} ${lost === 1 ? 'byte' : 'bytes'}` : 'intact';
    test(`HTTP 200 · ${style} ${edit} · ${verdict} (${plan})`, async () => {
      const chunks = replay(wire, plan);
      // The JSON marker is present even on the interrupted paths.
      assert.ok(Buffer.concat(chunks).includes('{"type":"message_stop"}'));
      const response = new Response(new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
      assert.equal(response.status, 200);
      assert.equal(await sawStop(response), expected);
    });
  }
}
