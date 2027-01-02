import { reference, replay } from '../index.js';

const frame = obj => 'data: ' + JSON.stringify(obj) + '\n\n';
const text = frame({ candidates: [{ content: { role: 'model', parts: [{ text: 'ação' }] } }] });
const stop = frame({ candidates: [{ finishReason: 'STOP' }] });
const failure = frame({ error: { code: 503, message: 'try later', status: 'UNAVAILABLE' } });
const cases = [
  ['complete', text + stop, true, true],
  ['partial', text + failure, false, true],
  ['no-store', text + stop, true, false],
];

const chatText = frame({ choices: [{ delta: { content: 'ação' }, finish_reason: null }] });
const finish = frame({ choices: [{ delta: {}, finish_reason: 'stop' }] });
const done = 'data: [DONE]\n\n';
const usage = frame({ choices: [], usage: { completion_tokens: 2 } });
const chatCases = [
  ['finish', chatText + finish, true, true],
  ['done', chatText + done, true, true],
  ['eof', chatText, false, true],
  ['usage-eof', chatText + usage, false, true],
  ['error', chatText + failure + done, false, true],
  ['private', chatText + finish + done, true, false],
];

class Mismatch extends Error {}
function expect(condition, label) {
  if (!condition) throw new Mismatch(label);
}

async function exercise(dispatch, wire, plan, success, store, compat) {
  const chat = compat === 'openai-chat';
  const history = new Map();
  let writes = 0;
  const reads = [];
  const stateStore = {
    get(id) { reads.push(id); return history.get(id); },
    set(id, messages) { writes++; history.set(id, structuredClone(messages)); },
  };
  const resume = success && store;
  let previous;
  for (const follow of [false, true]) {
    const output = [];
    const requests = [];
    let ended = 0;
    let result;
    try {
      result = await dispatch({
        clientProtocol: 'openai-responses',
        body: follow ? { input: 'next', stream: true, previous_response_id: previous }
          : { input: 'first', stream: true, store },
        route: { provider: 'local', modelId: 'test' },
        provider: { compat, baseUrl: 'https://example.invalid', token: 'local' },
        stateStore,
        res: { writeHead() {}, write(chunk) { output.push(Buffer.from(chunk)); }, end() { ended++; } },
        async fetchImpl(url, init) {
          requests.push(JSON.parse(init.body));
          const chunks = follow ? [Buffer.from(chat ? chatText + finish + done : text + stop)] : replay(wire, plan);
          return new Response(new ReadableStream({
            start(controller) {
              for (const bytes of chunks) controller.enqueue(bytes);
              controller.close();
            },
          }), { headers: { 'content-type': 'text/event-stream' } });
        },
      });
    } catch (err) {
      if (follow && err?.statusCode === 400) {
        expect(!resume, 'successful turn refused');
        expect(reads.length === 1 && reads[0].endsWith(previous) &&
          String(err.message).includes('previous_response_id'), 'unrelated rejection');
        expect(!requests.length && !writes && !output.length && !ended, 'side effect on refused turn');
        return;
      }
      throw new Mismatch('dispatcher threw');
    }
    expect(!follow || resume, 'unexpected continuation');
    expect(reads.length === Number(follow) && (!follow || history.has(reads[0])), 'history lookup');
    expect(requests.length === 1 && ended === 1 && result.status === 200, 'request or transport');
    const prior = chat
      ? requests[0].messages.filter(m => m.role === 'assistant').map(m => m.content)
      : requests[0].contents.filter(m => m.role === 'model').flatMap(m => m.parts.map(p => p.text));
    expect(prior.length === Number(follow) && (!follow || prior[0] === 'ação'), 'missing or duplicated history');
    const events = reference(Buffer.concat(output)).map(e => JSON.parse(e.data));
    const terminals = events.filter(e => ['response.failed', 'response.completed', 'response.incomplete'].includes(e.type));
    expect(terminals.length === 1 && terminals[0] === events.at(-1), 'terminal event count or order');
    const id = events[0]?.response?.id;
    const last = terminals[0];
    expect(events[0].type === 'response.created' && typeof id === 'string' && id.length &&
      id !== previous && last.response?.id === id, 'response identity');
    const status = success ? 'completed' : 'failed';
    expect(last.type === 'response.' + status && last.response.status === status && result.ok === success, 'terminal status');
    expect(events.filter(e => e.type === 'response.output_text.delta').map(e => e.delta).join('') === 'ação', 'text delta');
    expect(writes === (follow ? 2 : Number(resume)), 'unexpected history write');
    previous = id;
  }
}

// Each plan uses a fresh store shared only by its two requests.
export async function checkContinuation(dispatch, allCuts = false, compat = 'gemini') {
  if (!['gemini', 'openai-chat'].includes(compat)) throw new TypeError('unknown protocol');
  const suite = compat === 'openai-chat' ? chatCases : cases;
  let count = 0;
  for (const [style, ending] of [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']]) {
    for (const [name, body, success, store] of suite) {
      const wire = Buffer.from(body.replaceAll('\n', ending));
      const plans = ['whole', 'byte', 'utf8', 'crlf', 'seed:13'];
      if (allCuts) for (let i = 1; i < wire.length; i++) plans.push('split:' + i);
      for (const plan of plans) {
        try {
          await exercise(dispatch, wire, plan, success, store, compat);
        } catch (err) {
          const reason = err instanceof Mismatch ? err.message : 'unexpected adapter output';
          throw new Error(style + '-' + name + ' ' + plan + ': ' + reason);
        }
        count++;
      }
    }
  }
  return count;
}
