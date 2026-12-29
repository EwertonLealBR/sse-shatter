// Whole-buffer oracle, intentionally independent of the incremental example.
// WHATWG HTML 9.2.5–6. Only dispatched events matter; no reconnect handling.
export function reference(input) {
  const bytes = toBytes(input);
  const lines = new TextDecoder().decode(bytes).split(/\r\n|[\r\n]/);
  lines.pop(); // A trailing separator alone does not complete a blank line.

  const events = [];
  let id = '';
  let event = '';
  let data = [];
  for (const line of lines) {
    if (line === '') {
      if (data.length) events.push({ event: event || 'message', id, data: data.join('\n') });
      event = '';
      data = [];
      continue;
    }
    if (line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data.push(value);
    if (field === 'event') event = value;
    if (field === 'id' && !value.includes('\0')) id = value;
  }
  return events;
}

export const MAX_BYTES = 65536;

// A test runner or iframe can supply bytes from a different realm.
// Read the native view type and size even if the input shadows them.
const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
const viewType = Object.getOwnPropertyDescriptor(typedArray, Symbol.toStringTag).get;
const viewLength = Object.getOwnPropertyDescriptor(typedArray, 'length').get;

export function toBytes(input) {
  if (typeof input === 'string') {
    if (input.length > MAX_BYTES) throw new RangeError('Input exceeds 65536 bytes');
    input = new TextEncoder().encode(input);
  }
  if (viewType.call(input) !== 'Uint8Array') throw new TypeError('Expected a string or Uint8Array');
  if (viewLength.call(input) > MAX_BYTES) throw new RangeError('Input exceeds 65536 bytes');
  return new Uint8Array(input);
}
