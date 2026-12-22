// These synthetic endings belong to one bridge, not to SSE in general.
import { replay } from 'sse-shatter';

const event = (type, fields = {}) =>
  'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n';
const text = 'ação';
const prefix = event('content_block_delta', { delta: { type: 'text_delta', text } }) +
  event('content_block_stop');
const stop = event('message_stop');
const error = { type: 'invalid_request_error', message: 'synthetic timeout' };
const endings = [
  { status: 'complete', tail: event('message_delta', { delta: { stop_reason: 'end_turn' } }) + stop },
  { status: 'failed', tail: event('error', { error }) + stop, errorType: error.type },
  { status: 'interrupted', tail: '' },
];

function responseFor(tail, plan) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of replay(prefix + tail, plan)) controller.enqueue(chunk);
      controller.close();
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
}

export async function probeCompletion(read) {
  if (typeof read !== 'function') throw new TypeError('Expected a response reader');
  const failures = [];
  for (const { status, tail, errorType } of endings) {
    // The utf8 plan splits both ç and ã between their two bytes.
    for (const plan of ['whole', 'utf8']) {
      const response = responseFor(tail, plan);
      let reason;
      try {
        const got = await read(response);
        if (got?.text !== text) reason = 'text';
        else if (got.status !== status) reason = 'status';
        else if (got.errorType !== errorType) reason = 'error-type';
      } catch {
        reason = 'reader-threw';
      }
      if (reason) failures.push({ ending: status, plan, reason });
    }
  }
  return { ok: !failures.length, failures };
}
