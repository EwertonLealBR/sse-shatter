// Optional adapter for eventsource-parser 4.1.3 (Node 22.12+).
// Run from the checkout with --events to check metadata as well as text.
import { createParser } from 'eventsource-parser';

export default function parse(chunks) {
  let id = '';
  const events = [];
  // The parser strips one leading BOM. Preserve it here so a second survives.
  const reader = new TextDecoder('utf-8', { ignoreBOM: true });
  const parser = createParser({
    // An ID-only block also changes the last event ID. It persists across
    // blocks until a new value, including the empty string, replaces it.
    onId(value) {
      id = value;
    },
    onEvent({ event, data }) {
      events.push({ id, event: event || 'message', data });
    }
  });

  for (const chunk of chunks) {
    // A partial code point can produce no text before the first real input.
    const text = reader.decode(chunk, { stream: true });
    if (text) parser.feed(text);
  }
  const tail = reader.decode();
  if (tail) parser.feed(tail);
  parser.reset({ consume: true });
  return events;
}
