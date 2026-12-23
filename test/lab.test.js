import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { check, fixture, replay } from 'sse-shatter';
import naive from '../examples/broken.mjs';
import streaming from '../examples/streaming.mjs';

test('the browser lab slice and all 16 CLI offsets agree with the delta fixture', async () => {
  const page = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  const sample = /const original = '([^']+)'/.exec(page)[1];
  const bounds = /id="offset" type="range" min="(\d+)" max="(\d+)"/.exec(page);
  const [start, stop] = bounds.slice(1).map(Number);
  const input = fixture('delta');
  const bytes = Buffer.from(input);
  assert.equal(bytes.indexOf(sample), start);
  assert.equal(stop, start + Buffer.byteLength(sample));
  const failures = [];
  for (let n = start; n <= stop; n++) {
    const options = { only: 'split:' + n };
    const broken = await check(naive, input, options);
    const valid = await check(streaming, input, options);
    const cutInsideCharacter = (bytes[n] & 0xc0) === 0x80;
    assert.equal(broken.ok, !cutInsideCharacter, options.only);
    assert.equal(valid.ok, true, options.only);
    if (!broken.ok) failures.push(n);
  }
  assert.deepEqual(failures, [52, 54, 58, 59, 60, 63, 64]);
});

test('each lab download preserves the exact delta bytes and CLI record', () => {
  const page = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  const script = /<script id="fixture">([\s\S]*?)<\/script>/.exec(page);
  assert.ok(script, 'missing offline fixture');
  const download = runInNewContext(script[1] + '\ncreateReplay', { TextEncoder, btoa });
  const source = fixture('delta');
  for (let n = 50; n <= 65; n++) {
    const file = download(n);
    const plan = 'split:' + n;
    const chunks = replay(source, plan).map(part => Buffer.from(part).toString('base64'));
    assert.equal(file.name, 'sse-delta-' + n + '.json');
    assert.equal(file.json, JSON.stringify({ case: plan, chunks }) + '\n');
    assert.equal(file.remaining, Buffer.byteLength(source) - n);
  }
});
