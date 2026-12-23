// Offline contract for readers that yield decoded JSON objects from a Fetch Response.
import { isDeepStrictEqual } from 'node:util';
import { replay } from 'sse-shatter';

const samples = [
  {
    name: 'multiline',
    lines: ['data: {"a":1,', 'data: "b":2}', '', 'data: {"n":3}', '', ''],
    expected: [{ a: 1, b: 2 }, { n: 3 }],
  },
  {
    name: 'no-blank-line',
    lines: ['data: {"n":1}', '', 'data: {"n":2}', ''],
    expected: [{ n: 1 }],
  },
];

function* layouts(size) {
  yield 'whole';
  for (let i = 1; i < size; i++) yield 'split:' + i;
  yield 'byte';
}

async function compare(read, chunks, expected) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  let index = 0;
  try {
    for await (const value of await read(response)) {
      if (index === expected.length) return 'extra-event';
      if (!isDeepStrictEqual(value, expected[index])) return 'wrong-value';
      index++;
    }
  } catch {
    return 'reader-threw';
  }
  if (index < expected.length) return 'missing-event';
}

export async function probeJsonLines(read) {
  if (typeof read !== 'function') throw new TypeError('Expected a JSON stream reader');
  const failures = [];
  let checked = 0;
  for (const { name, lines, expected } of samples) {
    for (const [eol, separator] of Object.entries({ LF: '\n', CRLF: '\r\n', CR: '\r' })) {
      const bytes = new TextEncoder().encode(lines.join(separator));
      let failure;
      for (const plan of layouts(bytes.length)) {
        checked++;
        const reason = await compare(read, replay(bytes, plan), expected);
        if (!reason) continue;
        if (!failure) failure = { sample: name, eol, first: plan, reason, failed: 0 };
        failure.failed++;
      }
      if (failure) failures.push(failure);
    }
  }
  return { ok: failures.length === 0, checked, failures };
}
