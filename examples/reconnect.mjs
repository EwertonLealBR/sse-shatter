import { replay } from 'sse-shatter';

// Each row is one complete block, the committed ID and optional event data.
// Keep expectations independent of both the reader and the event-only oracle.
const blocks = {
  silent: [['id: 42\ndata: first\n\n', '42', 'first'], ['id: 7\n\n', '7']],
  reset: [['id: 8\r\ndata: ação\r\n\r\n', '8', 'ação'], ['id:\r\n\r\n', ''], ['data: last\r\n\r\n', '', 'last']],
  bare: [['id: a\r\r', 'a'], ['data: b\r\r', 'a', 'b'], ['id\r\r', '']],
  nul: [['id:  x\nid: bad\0id\n\n', ' x'], ['data:\n\n', ' x', '']],
};

export const reconnectCases = Object.freeze(Object.fromEntries(
  Object.entries(blocks).map(([key, rows]) => [key, rows.map(([wire]) => wire).join('')])
));

function* plans(length) {
  yield 'whole';
  yield 'byte';
  for (let i = 1; i < length; ++i) yield 'split:' + i;
  for (let i = 0; i < length; ++i) yield 'prefix:' + i;
}

function compare({ events, lastEventId }, checkpoints, length) {
  if (!Array.isArray(events) || typeof lastEventId !== 'string') return { reason: 'adapter-shape' };
  let cursor = '';
  let index = 0;
  for (const { end, id, data } of checkpoints) {
    if (length < end) break;
    cursor = id;
    if (data === undefined) continue;
    if (index >= events.length) return { reason: 'event-count' };
    const event = events[index];
    if (!event || typeof event.id !== 'string' || typeof event.data !== 'string') {
      return { reason: 'adapter-shape', index };
    }
    if (event.id !== id) return { reason: 'event-id', index };
    if (event.data !== data) return { reason: 'event-data', index };
    ++index;
  }
  if (index !== events.length) return { reason: 'event-count' };
  if (cursor !== lastEventId) return { reason: 'cursor' };
}

/** Check the reader's committed ID at EOF, including blocks without data. */
export async function probeReconnect(read) {
  if (typeof read !== 'function') throw new TypeError('Expected a reconnect reader');
  const encoder = new TextEncoder();
  let checked = 0;
  for (const [fixture, wire] of Object.entries(reconnectCases)) {
    const bytes = encoder.encode(wire);
    let offset = 0;
    const checkpoints = blocks[fixture].map(([part, id, data]) => {
      offset += encoder.encode(part).length;
      // The CR already finishes the blank line, even if EOF cuts off the LF.
      const end = part.endsWith('\r\n') ? offset - 1 : offset;
      return { end, id, data };
    });
    for (const plan of plans(bytes.length)) {
      const parts = replay(bytes, plan);
      const length = parts.reduce((n, part) => n + part.length, 0);
      ++checked;
      let mismatch;
      try {
        mismatch = compare((await read(parts)) ?? {}, checkpoints, length);
      } catch {
        mismatch = { reason: 'reader-threw' };
      }
      if (mismatch) return { ok: false, checked, fixture, case: plan, ...mismatch };
    }
  }
  return { ok: true, checked };
}
