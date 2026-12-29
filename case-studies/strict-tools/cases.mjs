// Generate synthetic SSE bytes only. No API calls, commands or registered tools.
import { replay } from 'sse-shatter';

function event(type, fields = {}) {
  return 'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n';
}

function block(index, city, complete) {
  const id = index === 0 ? 'toolu_a' : 'toolu_b';
  const start = event('content_block_start', {
    index, content_block: { type: 'tool_use', id, name: 'weather', input: {} }
  });
  const inputs = ['{"city":"' + city + '",', complete ? '"units":"celsius"}' : '"units":"cels'];
  const fragments = inputs.map(partial_json => event('content_block_delta', {
    index, delta: { type: 'input_json_delta', partial_json }
  })).join('');
  return start + fragments + (complete ? event('content_block_stop', { index }) : '');
}

const start = event('message_start', { message: {
  id: 'msg_test', type: 'message', role: 'assistant', content: [], model: 'mock',
  stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 }
}});
const reason = stop_reason => event('message_delta', {
  delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 32 }
});
const stop = event('message_stop');
const fail = event('error', { error: { type: 'overloaded_error', message: 'simulated' } });
const first = start + block(0, 'São Paulo', true);
const pair = first + block(1, 'Belém', true);
const cut = first + block(1, 'Belém', false);
const valid = pair + reason('tool_use') + stop;

const cases = [
  ['complete', valid],
  ['closed-limit', pair + reason('max_tokens') + stop],
  ['open-limit', cut + reason('max_tokens') + stop],
  ['open-schema', cut + reason('schema_enforcement_failed') + stop],
  ['open-error', cut + fail],
  ['eof-in-input', cut],
  ['eof-before-stop', valid, Buffer.byteLength(stop)],
  ['eof-in-stop', valid, 1]
];

export function* samples() {
  for (const [id, wire, drop = 0] of cases) {
    const end = Buffer.byteLength(wire) - drop;
    const data = drop ? replay(wire, 'prefix:' + end)[0] : wire;
    for (const plan of ['whole', 'utf8', 'byte']) {
      const chunks = replay(data, plan);
      yield { id, plan, chunks };
    }
  }
}
