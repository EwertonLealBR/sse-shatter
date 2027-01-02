// A provider can hide malformed events by returning a shorter, valid string.
// Pass in the same async reader your app uses after fetch. No network needed.
import { replay } from 'sse-shatter';
import { responseForChunks } from '../src/response.js';

const delta = content =>
  'data: ' + JSON.stringify({ id: 's', choices: [{ delta: { content } }] });
const bytes = new TextEncoder().encode(
  delta('Olá ') + '\n\n' + delta('ação') + '\n\ndata: [DONE]\n\n'
);

export async function probe(readText) {
  if (typeof readText !== 'function') throw new TypeError('Expected a response reader');

  async function check(plan) {
    try {
      const text = await readText(responseForChunks(replay(bytes, plan)));
      return text === 'Olá ação' ? null : 'text-mismatch';
    } catch {
      return 'reader-threw';
    }
  }

  // A broken unsplit response cannot tell us anything about fragmentation.
  const baseline = await check('whole');
  if (baseline) return { ok: false, cuts: 0, failed: 0, first: 'whole', reason: baseline };

  const result = { ok: true, cuts: 0, failed: 0 };
  for (let i = 1; i < bytes.length; i++) {
    const plan = 'split:' + i;
    const reason = await check(plan);
    result.cuts++;
    if (!reason) continue;
    if (result.ok) Object.assign(result, { ok: false, first: plan, reason });
    result.failed++;
  }
  return result;
}
