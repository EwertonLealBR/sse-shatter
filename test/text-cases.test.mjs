import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reference, replay } from 'sse-shatter';
import { checkText, readExample } from '../examples/check-text.mjs';
import web from '../examples/web.mjs';

const cases = JSON.parse(readFileSync(new URL('../examples/text-cases.json', import.meta.url)));
const cli = fileURLToPath(new URL('../examples/check-text.mjs', import.meta.url));
const total = cases.reduce((n, c) => n + Buffer.byteLength(c.wire) + 1, 0);

test('the portable cases have distinct IDs and match whole-buffer framing', () => {
  assert.equal(new Set(cases.map(c => c.id)).size, 34);
  assert.equal(cases.length, 34);
  for (const { id, format, wire, deltas } of cases) {
    assert.ok(id.startsWith(format + '.'));
    const events = reference(wire);
    const values = events.filter(e => e.data !== '[DONE]').map(e => JSON.parse(e.data));
    const text = values.filter(v => v.type !== 'message_stop').map(v => format === 'chat'
      ? v.choices[0].delta.content : v.delta.text);
    assert.deepEqual(text, deltas, id);
  }
});

test('one whole read, one byte at a time, and every two-chunk split', async () => {
  assert.equal(total, 2996);
  assert.deepEqual(await checkText(readExample), { checked: total, failed: 0 });
  assert.deepEqual(await checkText(async (...args) => readExample(...args), 'messages.utf8'),
    { checked: 108, failed: 0 });
});

test('literal Unicode separators and their JSON escapes deliver the same two deltas', () => {
  for (const hex of ['2028', '2029', '0085']) {
    const id = 'chat.u' + hex;
    const literal = cases.find(c => c.id === id);
    const escaped = cases.find(c => c.id === id + '-escaped');
    assert.ok(literal && escaped, id);
    const char = String.fromCodePoint(parseInt(hex, 16));
    assert.ok(literal.wire.includes(char));
    assert.equal(literal.wire.replace(char, '\\u' + hex), escaped.wire);
    assert.deepEqual(literal.deltas, ['A' + char + 'B', 'C']);
    assert.deepEqual(escaped.deltas, literal.deltas);
  }
});

test('Web Streams keeps the second BOM, including when the first one is split', async () => {
  for (const { id, wire } of cases.filter(c => c.id.includes('bom'))) {
    const expected = reference(wire);
    for (const plan of ['whole', 'byte', 'split:1', 'split:2', 'split:3', 'utf8']) {
      assert.deepEqual(await web(replay(wire, plan)), expected, id + ' ' + plan);
    }
  }
});

test('adapter failures identify a plan without including output or error text', async () => {
  const wrong = await checkText(() => ['private value'], 'chat.utf8');
  const threw = await checkText(() => { throw Error('private error'); }, 'chat.utf8');
  for (const [result, reason] of [[wrong, 'deltas'], [threw, 'reader-threw']]) {
    assert.deepEqual(result, { checked: 76, failed: 76, first: { id: 'chat.utf8', plan: 'whole', reason } });
  }
  await assert.rejects(checkText(null), TypeError);
  await assert.rejects(checkText(readExample, 'missing'), RangeError);
});

test('the public text helper and CLI can exercise just one format', async () => {
  const api = await import('sse-shatter/text');
  for (const [format, checked] of [['chat', 1495], ['messages', 1501]]) {
    const expected = { checked, failed: 0 };
    const report = await api.checkText(async (actual, chunks) => {
      assert.equal(actual, format);
      return api.readExample(actual, chunks);
    }, format);
    assert.deepEqual(report, expected);
    const p = spawnSync(process.execPath, [cli, format], { encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr);
    assert.deepEqual(JSON.parse(p.stdout), expected);
  }
});

test('CLI distinguishes broken examples and usage errors', () => {
  for (const [id, checked] of [['chat.utf8', 76], ['messages.utf8', 108]]) {
    const p = spawnSync(process.execPath, [cli, '--broken', id], { encoding: 'utf8' });
    assert.equal(p.status, 1);
    assert.deepEqual(JSON.parse(p.stdout), { checked, failed: 9, first: { id, plan: 'byte', reason: 'deltas' } });
  }
  const invalid = spawnSync(process.execPath, [cli, 'missing'], { encoding: 'utf8' });
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
});

test('locate the first failing two-chunk cut, then replay just that cut', async () => {
  const strict = (format, chunks) => {
    for (const chunk of chunks) new TextDecoder('utf-8', { fatal: true }).decode(chunk);
    return readExample(format, chunks);
  };
  const first = { id: 'chat.utf8', plan: 'split:45', reason: 'reader-threw' };
  const report = await checkText(strict, first.id, 'splits');
  assert.deepEqual(report, { checked: 74, failed: 8, first });
  const seen = [];
  const replayed = await checkText((format, chunks) => {
    seen.push(chunks.map(c => c.length));
    return strict(format, chunks);
  }, report.first.id, report.first.plan);
  assert.deepEqual(seen, [[45, 30]]);
  assert.deepEqual(replayed, { checked: 1, failed: 1, first });
  for (const plan of ['whole', 'split:1', 'split:44', 'split:46', 'split:74']) {
    assert.deepEqual(await checkText(strict, first.id, plan), { checked: 1, failed: 0 });
  }
  assert.equal((await checkText(strict, first.id, 'byte')).failed, 1);
});

test('reject invalid plans before calling a reader', async () => {
  let calls = 0;
  const read = () => { calls++; return []; };
  for (const plan of ['split:0', 'split:75', 'split:01', 'split:2.5', 'split:3\n', '', 4, null]) {
    await assert.rejects(checkText(read, 'chat.utf8', plan), RangeError);
  }
  for (const selector of ['chat', 'messages', undefined]) {
    await assert.rejects(checkText(read, selector, 'splits'), RangeError);
  }
  assert.equal(calls, 0);
});

test('CLI runs an exact text case plan and rejects usage errors', () => {
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const hit = run('--broken', '--plan', 'split:45', 'chat.utf8');
  assert.equal(hit.status, 1);
  assert.deepEqual(JSON.parse(hit.stdout), { checked: 1, failed: 1,
    first: { id: 'chat.utf8', plan: 'split:45', reason: 'deltas' } });
  const ok = run('--plan', 'splits', 'chat.utf8');
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), { checked: 74, failed: 0 });
  for (const args of [['--plan'], ['--plan', 'whole'], ['--plan', 'byte', 'messages'],
    ['--plan', 'split:75', 'chat.utf8'], ['--plan', 'PRIVATE', 'chat.utf8']]) {
    const p = run(...args);
    assert.equal(p.status, 2);
    assert.equal(p.stdout, '');
    assert.ok(!p.stderr.includes('PRIVATE'));
  }
});
