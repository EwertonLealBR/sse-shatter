import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { check, fixture, reference, replay } from 'sse-shatter';
import parse from '../examples/streaming.mjs';

test('the portable BOM cases keep one interpretation for all three-read layouts', async () => {
  const cases = JSON.parse(readFileSync(new URL('../examples/bom-cases.json', import.meta.url)));
  assert.equal(new Set(cases.map(c => c.id)).size, 6);
  let checked = 0;
  for (const { id, wire, data } of cases) {
    assert.deepEqual(reference(wire).map(e => e.data), data, id);
    const result = await check(parse, wire, { allPairs: true });
    assert.equal(result.ok, true, id);
    checked += result.checked;
  }
  assert.equal(checked, 2571);
});

test('empty read between CR and LF exposes a failure that every single cut misses', async () => {
  const input = 'data:a\r\ndata:b\n\n';
  // A faulty normalizer forgets a pending CR on a zero-length read.
  function forgetCR(chunks) {
    const decoder = new TextDecoder();
    let previousCR = false;
    let wire = '';
    for (const chunk of chunks) {
      let text = decoder.decode(chunk, { stream: true });
      if (previousCR && text.startsWith('\n')) text = text.slice(1);
      previousCR = text.endsWith('\r');
      wire += text.replace(/\r\n?/g, '\n');
    }
    return reference(wire).map(event => event.data);
  }
  assert.equal((await check(forgetCR, input, { allCuts: true })).ok, true);
  const failure = await check(forgetCR, input, { allPairs: true, isolate: true });
  assert.equal(failure.case, 'pair:7,7');
  assert.deepEqual(failure.isolation, { checked: 1 });
  assert.deepEqual(forgetCR(replay(input, failure.case)), ['a', 'b']);
  assert.deepEqual(parse(replay(input, failure.case)), ['a\nb']);
  assert.equal((await check(forgetCR, input, { only: failure.case })).reason, 'value');
});

test('all pairs visit every ordered three-read layout exactly once, including empty reads', async () => {
  for (const input of ['', 'ç', Buffer.from([0, 255, 13, 10])]) {
    const bytes = Buffer.from(input);
    const n = bytes.length;
    const layouts = new Set();
    const result = await check(async chunks => {
      assert.equal(chunks.length, 3);
      assert.deepEqual(Buffer.concat(chunks), bytes);
      assert.equal(new Set(chunks.map(c => c.buffer)).size, 3);
      layouts.add(chunks.map(c => c.length).join(','));
      chunks.forEach(c => c.fill(1));
      return [];
    }, input, { allPairs: true });
    assert.deepEqual(result, { ok: true, checked: (n + 1) * (n + 2) / 2 });
    assert.equal(layouts.size, result.checked);
  }
});

test('the pair sweep is bounded independently of explicit replay', async () => {
  let calls = 0;
  const read = () => { calls++; return []; };
  for (const only of ['pair:1,0', 'pair:0,3', 'pair:0,01', 'pair:1', 'pair:-1,2', 'pair:1,1,2']) {
    assert.throws(() => replay('ç', only), RangeError);
  }
  for (const extra of [{ only: 'whole' }, { allCuts: true }, { seed: 1 }, { trials: 0 }]) {
    await assert.rejects(check(read, 'a', { allPairs: true, ...extra }));
  }
  await assert.rejects(check(read, '', { allPairs: 1 }));
  await assert.rejects(check(read, 'ç'.repeat(81), { allPairs: true }));
  assert.equal(calls, 0);
  assert.deepEqual(await check(read, 'ç'.repeat(80), { allPairs: true }), { ok: true, checked: 13041 });
  assert.deepEqual(replay('a'.repeat(65536), 'pair:0,65536').map(c => c.length), [0, 65536, 0]);
  const failure = await check(() => ['wrong'], '', { only: 'pair:0,0', isolate: true });
  assert.equal(failure.case, 'pair:0,0');
  assert.equal(failure.isolation, undefined);
});

test('CLI preserves empty reads in JSON and offers exact replay', () => {
  function run(...args) {
    return spawnSync(process.execPath, ['bin/cli.js', ...args], {
      cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
  }
  const emit = run('emit', '--case', 'pair:52,52');
  assert.equal(emit.status, 0, emit.stderr);
  const { chunks } = JSON.parse(emit.stdout);
  assert.equal(chunks[1], '');
  const bytes = chunks.map(s => Buffer.from(s, 'base64'));
  assert.deepEqual(Buffer.concat(bytes), Buffer.from(fixture()));
  assert.equal(bytes[0].length, 52);
  const good = ['check', 'examples/streaming.mjs'];
  const sweep = run(...good, '--all-pairs', '--json');
  assert.equal(sweep.status, 0, sweep.stderr);
  assert.deepEqual(JSON.parse(sweep.stdout), { ok: true, checked: 10011 });
  const large = run(...good, '--all-pairs', '--fixture', 'tool');
  assert.equal(large.status, 2);
  assert.match(large.stderr, /160 bytes/);
  assert.equal(run(...good, '--fixture', 'tool', '--case', 'pair:0,160').status, 0);
  assert.equal(run('emit', '--case', 'pair:7,6').status, 2);
  const broken = run('check', 'examples/broken.mjs', '--case', 'pair:52,52');
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /--case pair:52,52/);
  for (const extra of [['--case', 'byte'], ['--seed', '1'], ['--trials', '2'], ['--all-cuts']]) {
    assert.equal(run(...good, '--all-pairs', ...extra).status, 2);
  }
});
