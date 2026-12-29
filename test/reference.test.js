import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { check, fixture, reference, replay } from 'sse-shatter';

test('accepts a Uint8Array subview from another realm and owns the replay', async () => {
  const input = runInNewContext('new Uint8Array(raw).subarray(1, -1)', {
    raw: new TextEncoder().encode('!data: ç\n\n?'),
  });
  assert.equal(input instanceof Uint8Array, false);
  assert.deepEqual(reference(input), [{ data: 'ç', event: 'message', id: '' }]);
  const chunks = replay(input, 'utf8');
  assert.equal(chunks.length, 2);
  const result = await check(parts => reference(Buffer.concat(parts)), input,
    { only: 'utf8', events: true });
  assert.deepEqual(result, { ok: true, checked: 1 });
  input.fill(0);
  assert.equal(Buffer.concat(chunks).toString(), 'data: ç\n\n');
});

test('keeps type and size limits across realms', () => {
  assert.throws(() => reference(runInNewContext('new Uint8Array(65537)')), RangeError);
  for (const value of [new DataView(new ArrayBuffer(1)), new Uint8ClampedArray(1),
    new Int8Array(1), new Uint16Array(1), {}]) {
    Object.defineProperty(value, Symbol.toStringTag, { value: 'Uint8Array' });
    assert.throws(() => reference(value), TypeError);
  }
});

test('uses the actual view size even when length is shadowed', () => {
  const input = new Uint8Array(65537);
  Object.defineProperty(input, 'length', { value: 12 });
  assert.throws(() => replay(input, 'whole'), RangeError);
  assert.equal(replay(input.subarray(1), 'whole')[0].length, 65536);
});

test('joins data across mixed separators and inherits IDs', () => {
  assert.deepEqual(reference(fixture('edges')), [
    { data: '\n second', event: 'message', id: '5' },
    { data: 'a:b', event: 'custom', id: '5' },
    { data: '', event: 'message', id: '' },
  ]);
});

test('strips only the first BOM, ignores fields literally and resets event type', () => {
  const input = '\uFEFFdata: one\nevent: action\n\n\uFEFFdata: skip\nData: ignored\n\n' +
    'event: abandoned\n: ping\nretry: 10\n\ndata:\t two  \n\n';
  assert.deepEqual(reference(input), [
    { data: 'one', event: 'action', id: '' },
    { data: '\t two  ', event: 'message', id: '' },
  ]);
});

test('honors CR, LF and CRLF including EOF after a final CR', () => {
  for (const eol of ['\r', '\n', '\r\n']) {
    assert.deepEqual(reference('data: hi' + eol + eol), [
      { data: 'hi', event: 'message', id: '' },
    ]);
    assert.deepEqual(reference('data: hi' + eol), []);
  }
});

test('discards a partial event, even when its final line contains valid JSON', () => {
  for (const input of ['', 'data: true', 'data: true\n', 'data: true\r\n: keepalive\n']) {
    assert.deepEqual(reference(input), []);
  }
  assert.deepEqual(reference(fixture('cutoff')).map(e => e.data), ['{"ok":true}']);
});

test('uses UTF-8 replacement semantics for malformed bytes', () => {
  const input = Buffer.concat([Buffer.from('data:'), Buffer.of(0xff), Buffer.from('\n\n')]);
  assert.equal(reference(input)[0].data, '\ufffd');
});

test('SSE boundaries are independent of JSON validity', () => {
  const [first, done] = reference(fixture('malformed'));
  assert.throws(() => JSON.parse(first.data), SyntaxError);
  assert.equal(done.data, '[DONE]');
  const delta = reference(fixture())[1].data;
  assert.equal(delta, '{"text":\n"fim"}');
  assert.equal(JSON.parse(delta).text, 'fim');
});

test('partial tool arguments concatenate at the application layer', () => {
  const fragments = reference(fixture('tool')).slice(0, 2).map(e => JSON.parse(e.data).partial_json);
  assert.deepEqual(JSON.parse(fragments.join('')), { city: 'São Paulo' });
});

test('rejects too much input, unknown fixtures and non-text values', () => {
  assert.throws(() => reference('😅'.repeat(16385)), RangeError);
  assert.equal(reference('a'.repeat(65536)).length, 0);
  assert.throws(() => reference(new Uint8Array(65537)), RangeError);
  assert.throws(() => reference({}), TypeError);
  assert.throws(() => fixture('__proto__'), RangeError);
});
