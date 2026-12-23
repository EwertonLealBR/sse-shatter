// A framing probe for the bundled synthetic text deltas. No network access.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { replay } from 'sse-shatter';
import parse from './streaming.mjs';

const cases = JSON.parse(readFileSync(new URL('./text-cases.json', import.meta.url), 'utf8'));

export function readExample(format, chunks) {
  const deltas = [];
  for (const data of parse(chunks)) {
    if (format === 'chat' && data === '[DONE]') break;
    const frame = JSON.parse(data);
    if (format === 'messages' && frame.type === 'message_stop') break;
    const value = format === 'chat' ? frame.choices?.[0]?.delta?.content
      : frame.type === 'content_block_delta' ? frame.delta?.text : undefined;
    if (typeof value === 'string') deltas.push(value);
  }
  return deltas;
}

function broken(format, chunks) {
  // Deliberate mistake. Decoding each read separately loses partial characters.
  const text = chunks.map(chunk => new TextDecoder().decode(chunk)).join('');
  return readExample(format, [new TextEncoder().encode(text)]);
}

function* plans(length) {
  yield 'whole';
  yield 'byte';
  for (let i = 1; i < length; i++) yield 'split:' + i;
}

function selectCases(selector) {
  return selector === undefined ? cases
    : cases.filter(item => item.format === selector || item.id === selector);
}

export async function checkText(read, selector) {
  if (typeof read !== 'function') throw new TypeError('Expected a text delta reader');
  const selected = selectCases(selector);
  if (!selected.length) throw new RangeError('Unknown text case');
  const report = { checked: 0, failed: 0 };
  for (const item of selected) {
    const bytes = new TextEncoder().encode(item.wire);
    for (const plan of plans(bytes.length)) {
      const chunks = replay(bytes, plan);
      report.checked++;
      let reason;
      try {
        const got = await read(item.format, chunks);
        if (!Array.isArray(got) || got.length !== item.deltas.length ||
            item.deltas.some((s, index) => s !== got[index])) reason = 'deltas';
      } catch {
        reason = 'reader-threw';
      }
      if (reason) {
        report.failed++;
        report.first ??= { id: item.id, plan, reason };
      }
    }
  }
  return report;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  const demo = args[0] === '--broken';
  if (demo) args.shift();
  if (args.length > 1 || !selectCases(args[0]).length) {
    console.error('Usage: node examples/check-text.mjs [--broken] [chat|messages|case-id]');
    process.exitCode = 2;
  } else {
    const report = await checkText(demo ? broken : readExample, args[0]);
    console.log(JSON.stringify(report));
    process.exitCode = report.failed ? 1 : 0;
  }
}
