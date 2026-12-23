import assert from 'node:assert/strict';
import test from 'node:test';
import parse from '../examples/streaming.mjs';
import { probeJsonLines } from 'sse-shatter/json-lines';

async function chunksOf(response) {
  const chunks = [];
  for await (const chunk of response.body) chunks.push(chunk);
  return chunks;
}

test('an async iterator gets a fresh stream for each byte layout', async () => {
  const streams = new Set();
  const report = await probeJsonLines(async function* (response) {
    assert.equal(response.headers.get('content-type'), 'text/event-stream');
    assert.ok(!streams.has(response.body));
    streams.add(response.body);
    for (const data of parse(await chunksOf(response))) yield JSON.parse(data);
  });
  assert.equal(report.ok, true);
  assert.deepEqual(report.failures, []);
  assert.equal(streams.size, report.checked);
  // For a body of N bytes: one whole, N-1 single cuts and one bytewise read.
  assert.equal(report.checked, 230);
});

test('a reader can pass whole and break at the LF after the first field', async () => {
  const report = await probeJsonLines(async response => {
    const chunks = await chunksOf(response);
    // Simulate treating a final LF on the first read as a blank line.
    if (chunks.length > 1 && chunks[0].at(-1) === 10) {
      chunks.splice(1, 0, Uint8Array.of(10));
    }
    return parse(chunks).map(data => JSON.parse(data));
  });
  assert.equal(report.ok, false);
  const lf = report.failures.find(f => f.sample === 'multiline' && f.eol === 'LF');
  assert.equal(lf.first, 'split:' + 'data: {"a":1,\n'.length);
  assert.equal(lf.reason, 'reader-threw');
});

test('a reader that flushes at EOF dispatches a valid but unfinished object', async () => {
  const report = await probeJsonLines(async response => {
    const chunks = await chunksOf(response);
    return parse([...chunks, Uint8Array.of(10, 10)]).map(data => JSON.parse(data));
  });
  assert.equal(report.ok, false);
  assert.equal(report.failures.length, 3);
  assert.deepEqual(report.failures.map(f => [f.eol, f.failed]), [['LF', 30], ['CRLF', 33], ['CR', 30]]);
  for (const entry of report.failures) {
    assert.equal(entry.sample, 'no-blank-line');
    assert.equal(entry.first, 'whole');
    assert.equal(entry.reason, 'extra-event');
  }
});

test('the same objects in reverse order fail only the two-event sample', async () => {
  const report = await probeJsonLines(async response =>
    parse(await chunksOf(response)).reverse().map(data => JSON.parse(data)));
  assert.equal(report.failures.length, 3);
  assert.ok(report.failures.every(f => f.sample === 'multiline' && f.reason === 'wrong-value'));
});

test('report missing or wrong values without including their contents', async () => {
  const missing = await probeJsonLines(() => []);
  assert.equal(missing.failures.length, 6);
  assert.ok(missing.failures.every(f => f.reason === 'missing-event'));
  const wrong = await probeJsonLines(() => [{ private: 'secret' }]);
  assert.equal(wrong.failures.length, 6);
  assert.ok(wrong.failures.every(f => f.reason === 'wrong-value'));
  assert.ok(!JSON.stringify(wrong).includes('secret'));
});

test('an adapter error cannot leak its message into the report', async () => {
  const report = await probeJsonLines(async function* () { throw new Error('private'); });
  assert.equal(report.ok, false);
  assert.equal(report.failures.length, 6);
  assert.ok(report.failures.every(f => f.reason === 'reader-threw'));
  assert.ok(!JSON.stringify(report).includes('private'));
  await assert.rejects(probeJsonLines(null), TypeError);
});
