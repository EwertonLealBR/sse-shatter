import test from 'node:test';
import assert from 'node:assert/strict';
import { check, fixture, fixtures, reference } from 'sse-shatter';
import broken from '../examples/broken.mjs';
import parse from '../examples/streaming.mjs';
import web from '../examples/web.mjs';

for (const name of fixtures) {
  test('streaming adapter tolerates all single splits and prefixes of ' + name, async () => {
    const input = fixture(name);
    const result = await check(parse, input, { allCuts: true });
    assert.deepEqual(result, { ok: true, checked: 11 + 2 * Buffer.byteLength(input) });
  });
}

test('isolates the damaged character with one exact cut', async () => {
  const result = await check(broken, fixture(), { isolate: true });
  assert.deepEqual(result, {
    ok: false, checked: 2, case: 'utf8', chunks: 8, reason: 'value', index: 0,
    field: 'data', offset: 10, isolation: { checked: 1, match: 'split:52' },
  });
  const replay = await check(broken, fixture(), { only: result.isolation.match });
  assert.equal(replay.offset, 10);
  assert.equal(replay.chunks, 2);
});

test('fetch-style reader preserves data, event names and IDs across Web Streams', async () => {
  for (const name of fixtures) {
    const result = await check(web, fixture(name), { events: true });
    assert.equal(result.ok, true, name + ' ' + JSON.stringify(result));
  }
});

test('isolation stays bounded and does not invent a minimal case', async () => {
  const result = await check(chunks => chunks.length > 2 ? ['bad'] : parse(chunks),
    fixture(), { only: 'byte', isolate: true });
  assert.deepEqual(result.isolation, { checked: 64 });
});

test('distinguishes event metadata compared in full-event mode', async () => {
  const adapter = async chunks => reference(Buffer.concat(chunks));
  assert.deepEqual(await check(adapter, fixture(), { events: true, trials: 0 }), { ok: true, checked: 4 });
  const result = await check(async chunks => {
    const events = await adapter(chunks);
    events[2].id = '';
    return events;
  }, fixture(), { events: true });
  assert.equal(result.index, 2);
  assert.equal(result.field, 'id');
  assert.equal(result.case, 'whole');
});

test('detects a parser dispatching incomplete frames only at EOF', async () => {
  const eager = chunks => parse([...chunks, Buffer.from('\n\n')]);
  const result = await check(eager, 'data: hello\n\n', { allCuts: true });
  assert.equal(result.case, 'prefix:4');
  assert.equal(result.reason, 'count');
  assert.equal(result.actual, 1);
  assert.equal(result.expected, 0);
});

test('never echoes adapter exceptions or data in reports', async () => {
  for (const adapter of [
    async () => { throw new Error('synthetic-canary'); },
    () => ['synthetic-canary'],
    () => ({ message: 'synthetic-canary' }),
    () => [null],
  ]) {
    const result = await check(adapter, 'data: other-canary\n\n');
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /canary/);
  }
});

test('an adapter cannot permanently mutate input between cases', async () => {
  const input = Buffer.from(fixture());
  const result = await check(chunks => {
    const items = parse(chunks);
    chunks.forEach(chunk => chunk.fill(0));
    chunks.length = 0;
    return items;
  }, input);
  assert.deepEqual(result, { ok: true, checked: 12 });
  assert.equal(input.toString(), fixture());
});

test('seed increments wrap and replay exactly', async () => {
  let i = 0;
  const result = await check(chunks => ++i === 6 ? [] : parse(chunks), fixture(),
    { seed: 4294967295, trials: 2 });
  assert.equal(result.case, 'seed:0');
});

test('invalid options fail before calling user code', async () => {
  let calls = 0;
  const parser = () => { calls++; return []; };
  for (const options of [
    { seed: -1 }, { trials: 257 }, { trials: 1.5 }, { only: 'whole', seed: 0 },
    { only: 'typo' }, { typo: true }, { events: 'false' }, [], null,
  ]) await assert.rejects(check(parser, 'hi', options));
  await assert.rejects(check(null, 'hi'));
  await assert.rejects(check(parser, 'a'.repeat(2049), { allCuts: true }));
  assert.equal(calls, 0);
});

test('reusing options across concurrent checks cannot change event comparison', async () => {
  const opts = { events: true, trials: 0 };
  const full = check(web, fixture(), opts);
  opts.events = false;
  const data = check(parse, fixture(), opts);
  for (const result of await Promise.all([full, data])) {
    assert.deepEqual(result, { ok: true, checked: 4 });
  }
});

test('a switch to data-only output after the first read still fails full-event mode', async () => {
  const opts = { events: true, trials: 0 };
  const pending = check(chunks => chunks.length === 1
    ? reference(Buffer.concat(chunks)) : parse(chunks), fixture(), opts);
  opts.events = false;
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.case, 'utf8');
  assert.equal(result.reason, 'adapter-shape');
});

test('isolation stays enabled if the caller reuses the options object', async () => {
  const opts = { isolate: true };
  const pending = check(broken, fixture(), opts);
  opts.isolate = false;
  assert.deepEqual((await pending).isolation, { checked: 1, match: 'split:52' });
});
