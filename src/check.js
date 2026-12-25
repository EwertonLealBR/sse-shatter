import { reference, toBytes } from './reference.js';
import { replay, plans } from './replay.js';

function difference(actual, expected, events) {
  if (!Array.isArray(actual)) return { reason: 'adapter-shape' };
  const count = Math.min(actual.length, expected.length);
  for (let index = 0; index < count; ++index) {
    const item = events ? actual[index] : { data: actual[index] };
    for (const field of events ? ['data', 'event', 'id'] : ['data']) {
      if (typeof item?.[field] !== 'string') return { reason: 'adapter-shape', index, field };
      const left = expected[index][field];
      const right = item[field];
      if (left === right) continue;
      // First differing UTF-16 code unit. Avoid including either payload in CI.
      let offset = 0;
      while (left[offset] === right[offset]) ++offset;
      return { reason: 'value', index, field, offset };
    }
  }
  if (actual.length !== expected.length) {
    return { reason: 'count', index: count, expected: expected.length, actual: actual.length };
  }
}

async function run(parser, chunks, expected, events) {
  try {
    return difference(await parser(chunks), expected, events);
  } catch {
    return { reason: 'adapter-threw' };
  }
}

// Try the original boundaries one by one. Keep the search bounded, even
// when the failing case feeds a large file to the adapter byte by byte.
async function isolate(parser, bytes, expected, events, boundaries, failure) {
  let checked = 0;
  for (const offset of boundaries) {
    const name = 'split:' + offset;
    const observed = await run(parser, replay(bytes, name), expected, events);
    ++checked;
    if (observed && Object.keys(failure).every(key => observed[key] === failure[key])) {
      return { checked, match: name };
    }
  }
  return { checked };
}

export async function check(parser, input, options = {}) {
  if (typeof parser !== 'function') throw new TypeError('Expected parser function');
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Expected options object');
  }
  for (const key of Object.keys(options)) {
    if (!['only', 'seed', 'trials', 'allCuts', 'allPairs', 'events', 'isolate'].includes(key)) {
      throw new TypeError('Unknown check option');
    }
    if (['events', 'allCuts', 'allPairs', 'isolate'].includes(key) && typeof options[key] !== 'boolean') {
      throw new TypeError('Expected boolean option');
    }
  }
  if (options.allPairs && [options.only, options.seed, options.trials, options.allCuts].some(
    value => value !== undefined
  )) throw new TypeError('Do not combine allPairs with another plan or generator');
  if (options.only !== undefined && [options.seed, options.trials, options.allCuts].some(
    value => value !== undefined
  )) throw new TypeError('Do not combine only with a case generator');

  // Like plans(), capture settings before the first asynchronous adapter call.
  const { events, isolate: shouldIsolate } = options;
  const bytes = toBytes(input);
  const complete = reference(bytes);
  let checked = 0;
  for (const plan of plans(bytes.length, options)) {
    const chunks = replay(bytes, plan);
    const truncate = plan.startsWith('prefix:');
    // A disconnect can follow several reads. Compare all delivered bytes.
    const expected = truncate
      ? reference(bytes.subarray(0, chunks.reduce((n, chunk) => n + chunk.length, 0)))
      : complete;
    const count = chunks.length;
    const boundaries = [];
    if (shouldIsolate && count > 2) {
      let offset = 0;
      for (let i = 0; i < Math.min(64, count - 1); ++i) {
        offset += chunks[i].length;
        if (offset > 0 && offset < bytes.length && offset !== boundaries.at(-1)) boundaries.push(offset);
      }
    }
    ++checked;
    const failure = await run(parser, chunks, expected, events);
    if (failure) {
      if (boundaries.length) {
        failure.isolation = await isolate(parser, bytes, expected, events, boundaries, failure);
      }
      return { ok: false, checked, case: plan, chunks: count, ...failure };
    }
  }
  return { ok: true, checked };
}
