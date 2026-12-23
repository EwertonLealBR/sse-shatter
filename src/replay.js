import { toBytes } from './reference.js';

const MODULUS = 2 ** 32;
export const MAX_PAIR_BYTES = 160;

function* randomCuts(length, seed) {
  let offset = 0;
  let state = seed;
  while (offset < length) {
    // Fixed 32-bit LCG, use high bits for stable chunk sizes in [1, 32].
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    offset += 1 + (state >>> 27);
    if (offset < length) yield offset;
  }
}

function* cuts(bytes, plan) {
  if (plan === 'whole') return;
  if (plan === 'byte' || plan === 'utf8' || plan === 'crlf') {
    for (let i = 1; i < bytes.length; ++i) {
      if (plan === 'byte' ||
          (plan === 'utf8' && (bytes[i] & 0xc0) === 0x80) ||
          (plan === 'crlf' && bytes[i - 1] === 13 && bytes[i] === 10)) yield i;
    }
    return;
  }
  const match = /^(split|seed):(0|[1-9]\d{0,9})$/.exec(plan);
  if (match) {
    const n = Number(match[2]);
    if (match[1] === 'seed' && n < MODULUS) {
      yield* randomCuts(bytes.length, n);
      return;
    }
    if (match[1] === 'split' && n > 0 && n < bytes.length) {
      yield n;
      return;
    }
  }
  throw new RangeError('Unknown case or offset out of range');
}

export function replay(input, plan) {
  const bytes = toBytes(input);
  if (typeof plan !== 'string') throw new TypeError('Expected case name');
  const pair = /^pair:(0|[1-9]\d{0,4}),(0|[1-9]\d{0,4})$/.exec(plan);
  if (pair) {
    const a = Number(pair[1]);
    const b = Number(pair[2]);
    if (a > b || b > bytes.length) throw new RangeError('Expected ordered cuts within input');
    // Empty reads are observable here, including before and after the payload.
    return [bytes.slice(0, a), bytes.slice(a, b), bytes.slice(b)];
  }
  const prefix = /^prefix:(0|[1-9]\d{0,9})(?:@split:([1-9]\d{0,9}))?$/.exec(plan);
  if (prefix) {
    const end = Number(prefix[1]);
    if (end >= bytes.length) throw new RangeError('Expected a shorter prefix');
    if (prefix[2] !== undefined) {
      const cut = Number(prefix[2]);
      if (cut >= end) throw new RangeError('Expected a cut inside the prefix');
      return [bytes.slice(0, cut), bytes.slice(cut, end)];
    }
    return end ? [bytes.slice(0, end)] : [];
  }
  const chunks = [];
  let start = 0;
  for (const end of cuts(bytes, plan)) {
    chunks.push(bytes.slice(start, end));
    start = end;
  }
  if (start < bytes.length) chunks.push(bytes.slice(start));
  return chunks;
}

export function* plans(length, { only, seed = 42, trials = 8, allCuts = false, allPairs = false }) {
  if (allPairs) {
    if (length > MAX_PAIR_BYTES) throw new RangeError('Pair search requires at most ' + MAX_PAIR_BYTES + ' bytes');
    for (let a = 0; a <= length; ++a) {
      for (let b = a; b <= length; ++b) yield 'pair:' + a + ',' + b;
    }
    return;
  }
  if (only !== undefined) {
    yield only;
    return;
  }
  if (!Number.isInteger(seed) || seed < 0 || seed >= MODULUS) {
    throw new RangeError('Expected a 32-bit unsigned seed');
  }
  if (!Number.isInteger(trials) || trials < 0 || trials > 256) {
    throw new RangeError('Expected 0–256 trials');
  }
  if (allCuts && length > 2048) throw new RangeError('All cuts requires at most 2048 bytes');
  yield 'whole';
  yield 'utf8';
  yield 'crlf';
  yield 'byte';
  for (let i = 0; i < trials; ++i) yield 'seed:' + ((seed + i) >>> 0);
  if (allCuts) {
    for (let i = 1; i < length; ++i) yield 'split:' + i;
    for (let i = 0; i < length; ++i) yield 'prefix:' + i;
  }
}
