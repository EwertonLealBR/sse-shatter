// Compare data payloads before interpreting provider-specific errors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { reference, replay } from 'sse-shatter';
import parse from '../examples/streaming.mjs';

const cases = JSON.parse(readFileSync(new URL('./error-fields.json', import.meta.url), 'utf8'));

for (const { name, wire, data } of cases) {
  test(name, () => {
    for (const eol of ['\n', '\r\n', '\r']) {
      const input = wire.replaceAll('\n', eol);
      assert.deepEqual(reference(input).map(event => event.data), data);
      const size = Buffer.byteLength(input);
      const plans = ['whole', 'byte'];
      for (let i = 1; i < size; ++i) plans.push('split:' + i);
      for (const plan of plans) {
        const chunks = replay(input, plan);
        assert.deepEqual(parse(chunks), data, name + ' ' + JSON.stringify(eol) + ' ' + plan);
      }
    }
  });
}

test('a substring search sees a fake error and misses a real one', () => {
  const matches = name => {
    const { wire } = cases.find(item => item.name === name);
    return Array.from(wire.matchAll(/data:\s*(\{[^\n]+\})/g), m => JSON.parse(m[1]));
  };
  assert.deepEqual(matches('comment'), [{ error: 'demo' }, { ok: 1 }]);
  assert.deepEqual(matches('one-line'), [{ error: 'demo' }]);
  assert.deepEqual(matches('two-lines'), []);
});
