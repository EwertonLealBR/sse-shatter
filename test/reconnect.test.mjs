import test from 'node:test';
import assert from 'node:assert/strict';
import { reference, replay } from 'sse-shatter';
import * as probes from 'sse-shatter/probes';

// Independent check for these short streams. Append a data event after the
// last complete block, so the ordinary event reader exposes its inherited ID.
function observe(parts) {
  const text = Buffer.concat(parts).toString().replace(/\r\n|\r/g, '\n');
  const cut = text.lastIndexOf('\n\n');
  const complete = cut < 0 ? '' : text.slice(0, cut + 2);
  const events = reference(complete + 'data: sentinel\n\n');
  return { lastEventId: events.pop().id, events };
}

test('accepts a reader across cuts and disconnects, including CR before optional LF', async () => {
  const seen = new Set();
  const result = await probes.probeReconnect(async parts => {
    seen.add(Buffer.concat(parts).toString());
    return observe(parts);
  });
  assert.equal(result.ok, true);
  assert.ok(seen.has('id: 42\ndata: first\n\nid: 7\n'));
  assert.ok(seen.has('id: 42\ndata: first\n\nid: 7\n\n'));
  assert.ok([...seen].some(text => text.endsWith('\r\n\r')));
  assert.ok(seen.has(''));
  assert.ok(result.checked > seen.size);
});

test('a correct message list can hide a stale cursor', async () => {
  const result = await probes.probeReconnect(parts => {
    const { events } = observe(parts);
    return { events, lastEventId: events.at(-1)?.id ?? '' };
  });
  assert.deepEqual(result, { ok: false, checked: 1, fixture: 'silent', case: 'whole', reason: 'cursor' });
});

test('rejects a reader that advances on an unterminated event', async () => {
  const result = await probes.probeReconnect(parts => {
    const out = observe(parts);
    if (Buffer.concat(parts).toString().endsWith('id: 7\n')) out.lastEventId = '7';
    return out;
  });
  assert.equal(result.reason, 'cursor');
  assert.equal(result.case, 'prefix:' + Buffer.byteLength('id: 42\ndata: first\n\nid: 7\n'));
});

test('distinguishes the ID of an earlier event from the final cursor', async () => {
  const result = await probes.probeReconnect(parts => {
    const out = observe(parts);
    for (const event of out.events) event.id = out.lastEventId;
    return out;
  });
  assert.equal(result.reason, 'event-id');
  assert.equal(result.index, 0);
});

test('checks empty reset, bare reset and NUL rejection separately', async () => {
  for (const [fixture, match] of [['reset', 'id:\r\n\r'], ['bare', '\rid\r\r'], ['nul', '\0']]) {
    const result = await probes.probeReconnect(parts => {
      const out = observe(parts);
      if (Buffer.concat(parts).toString().includes(match)) out.lastEventId = 'bad';
      return out;
    });
    assert.equal(result.fixture, fixture);
    assert.equal(result.reason, 'cursor');
  }
});

test('detects wrong text after one exact cut, without echoing it', async () => {
  const result = await probes.probeReconnect(parts => {
    const out = observe(parts);
    if (parts.length === 2 && parts[0].length === 6) out.events[0].data = 'private';
    return out;
  });
  assert.equal(result.reason, 'event-data');
  assert.equal(result.case, 'split:6');
  const parts = replay(probes.reconnectCases[result.fixture], result.case);
  assert.equal(parts[0].length, 6);
  assert.equal(observe(parts).events[0].data, 'first');
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('a reader can consume the arrays without affecting another plan', async () => {
  const result = await probes.probeReconnect(parts => {
    const state = observe(parts);
    for (const part of parts) part.fill(0);
    parts.length = 0;
    return state;
  });
  const count = Object.values(probes.reconnectCases).reduce((n, wire) => n + 2 * Buffer.byteLength(wire) + 1, 0);
  assert.deepEqual(result, { ok: true, checked: count });
});

test('requires real messages even with the correct final cursor', async () => {
  for (const events of [[], [,], Array(2)]) {
    const result = await probes.probeReconnect(() => ({ events, lastEventId: '7' }));
    assert.equal(result.ok, false);
    assert.match(result.reason, /^(event-count|adapter-shape)$/);
  }
});

test('rejects bad adapters and keeps diagnostics free of thrown details and IDs', async () => {
  await assert.rejects(probes.probeReconnect(null), TypeError);
  for (const read of [
    () => { throw new Error('private'); },
    async () => ({ get lastEventId() { throw new Error('private'); } }),
    () => null, () => ({ events: [] }), () => ({ events: 'private', lastEventId: '7' }),
    () => ({ events: [{ data: 'first', id: '42' }], lastEventId: 'private' }),
  ]) {
    const result = await probes.probeReconnect(read);
    assert.equal(result.ok, false);
    assert.ok(!JSON.stringify(result).includes('private'));
  }
});
