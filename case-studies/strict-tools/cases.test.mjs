import assert from 'node:assert/strict';
import test from 'node:test';
import parse from '../../examples/streaming.mjs';
import { samples } from './cases.mjs';

const expected = new Map([
  ['complete', [2, 'tool_use', 'message_stop']],
  ['closed-limit', [2, 'max_tokens', 'message_stop']],
  ['open-limit', [1, 'max_tokens', 'message_stop']],
  ['open-schema', [1, 'schema_enforcement_failed', 'message_stop']],
  ['open-error', [1, undefined, 'error']],
  ['eof-in-input', [1, undefined, 'content_block_delta']],
  ['eof-before-stop', [2, 'tool_use', 'message_delta']],
  ['eof-in-stop', [2, 'tool_use', 'message_delta']],
]);

test('strict weather calls need both a successful reason and the last event', () => {
  const seen = new Set();
  for (const { id, plan, chunks } of samples()) {
    const key = id + '/' + plan;
    assert.ok(['whole', 'utf8', 'byte'].includes(plan));
    assert.ok(!seen.has(key), key);
    seen.add(key);
    const events = parse(chunks).map(data => JSON.parse(data));
    const closed = events.filter(e => e.type === 'content_block_stop').length;
    const reason = events.find(e => e.type === 'message_delta')?.delta.stop_reason;
    const last = events.at(-1).type;
    assert.deepEqual([closed, reason, last], expected.get(id), key);
    assert.equal(reason === 'tool_use' && last === 'message_stop', id === 'complete', key);
    const calls = events.filter(e => e.type === 'content_block_start');
    assert.deepEqual(calls.map(e => e.content_block.id), ['toolu_a', 'toolu_b']);
    for (const [index, city] of ['São Paulo', 'Belém'].entries()) {
      const input = events.filter(e => e.type === 'content_block_delta' && e.index === index)
        .map(e => e.delta.partial_json).join('');
      if (index < closed) assert.deepEqual(JSON.parse(input), { city, units: 'celsius' });
      else assert.equal(input, '{"city":"Belém","units":"cels');
    }
  }
  assert.equal(seen.size, 3 * expected.size);
});

test('the last two EOF cases differ from the complete response only at the end', () => {
  const wire = new Map();
  for (const { id, plan, chunks } of samples()) {
    const bytes = Buffer.concat(chunks);
    if (plan === 'whole') wire.set(id, bytes);
    else assert.deepEqual(bytes, wire.get(id));
    if (plan === 'byte') assert.ok(chunks.every(c => c.length === 1));
    if (plan === 'utf8') assert.ok(chunks.some(c => (c[0] & 0xc0) === 0x80));
  }
  const complete = wire.get('complete');
  const stop = Buffer.from('event: message_stop\ndata: {"type":"message_stop"}\n\n');
  assert.deepEqual(Buffer.concat([wire.get('eof-before-stop'), stop]), complete);
  assert.deepEqual(wire.get('eof-in-stop'), complete.subarray(0, -1));
});
