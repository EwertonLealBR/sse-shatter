// From a checkout with TypeScript installed:
// tsc --strict --noEmit --target es2022 --module nodenext test/web-bytes.mts
import { check, replay } from 'sse-shatter';
import { probeDelivery, probeReconnect, reconnectCases } from 'sse-shatter/probes';

// Input may be shared. The chunks are owned copies, even for an empty read.
const wire = new TextEncoder().encode('data: ok\n\n');
const input = new Uint8Array(new SharedArrayBuffer(wire.length));
input.set(wire);
const chunks = replay(input, 'pair:2,2');
input.fill(0);
for (const chunk of chunks) {
  const buffer: ArrayBuffer = chunk.buffer;
  if (!(buffer instanceof ArrayBuffer)) throw new Error('expected owned bytes');
  if ((await new Response(chunk).arrayBuffer()).byteLength !== chunk.byteLength) {
    throw new Error('fetch changed chunk length');
  }
}
if (await new Blob(chunks).text() !== 'data: ok\n\n') throw new Error('aliased input');

const result = await check(async parts => {
  const text = await new Blob(parts).text();
  return [text.slice(6, -2)];
}, wire, { allPairs: true });
if (!result.ok) throw new Error('unexpected data');

const delivery = await probeDelivery(async ({ stream, onChunk }) => {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // This probe provides one ASCII event per read.
      const text = await new Response(value).text();
      onChunk(JSON.parse(text.trim().slice(6)));
    }
  } finally {
    reader.releaseLock();
  }
});
if (!delivery.ok) throw new Error('unexpected delivery');

const empty = await probeReconnect(async parts => {
  await new Blob(parts).text();
  return { events: [], lastEventId: '' };
});
if (empty.ok || empty.reason !== 'event-count') throw new Error('expected a missing event');
replay(reconnectCases[empty.fixture], empty.case);
