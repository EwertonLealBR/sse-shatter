import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { replay, reference } from '../index.js';

const help = [
  'node case-studies/openbridge.mjs <OpenBridge checkout> [--quick | CASE PLAN]',
  'CASE = LF, CRLF or CR followed by -complete, -truncated or -error',
  'PLAN = whole, byte, utf8, crlf, seed:13 or split:N (byte offset)',
  'Example: node case-studies/openbridge.mjs ../openbridge LF-truncated whole',
].join('\n');

const start = 'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":5}}}\n\n';
const delta = 'data: {"type":"message_delta","usage":{"output_tokens":3}}\n\n';
const stop = 'event: message_stop\ndata: {"type":"message_stop"}\n\n';
const error = 'event: error\ndata: {"type":"error","error":{"message":"ação"}}\n\n';
const modelId = 'claude-sonnet-4-5';
const cases = new Map();
for (const [style, eol] of [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']]) {
  for (const [name, tail, ok] of [['complete', stop, true], ['truncated', stop.trimEnd(), false], ['error', error + stop, false]]) {
    cases.set(style + '-' + name, { wire: Buffer.from((start + delta + tail).replaceAll('\n', eol)), ok });
  }
}

function plansFor(wire, quick) {
  const plans = ['whole', 'byte', 'utf8', 'crlf', 'seed:13'];
  if (!quick) for (let n = 1; n < wire.length; n++) plans.push('split:' + n);
  return plans;
}

async function check({ startProxy, readStats }, name, { wire, ok }, plans) {
  const events = reference(wire).map(e => JSON.parse(e.data).type);
  assert.equal(events.at(-1) === 'message_stop' && !events.includes('error'), ok, 'Unexpected fixture outcome');
  const dir = await mkdtemp(join(tmpdir(), 'native-replay-'));
  const stateEnv = { XDG_CACHE_HOME: dir };
  let chunks, pins = 0, requests = 0;
  try {
    const proxy = await startProxy({
      providers: new Map([['mock', { baseUrl: 'http://mock.test', token: 'test', compat: 'anthropic' }]]),
      defaultRoute: { provider: 'mock', modelId: 'default' },
      models: [{ id: 'mock/' + modelId, provider: 'mock', modelId }],
      stateEnv,
      rememberSessionModel: () => { pins++; return true; },
      fetchImpl: async (url) => {
        requests++;
        assert.equal(url, 'http://mock.test/messages');
        const stream = new ReadableStream({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            controller.close();
          },
        });
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      },
    });
    try {
      for (const plan of plans) {
        chunks = replay(wire, plan);
        const response = await fetch('http://127.0.0.1:' + proxy.port + '/v1/messages', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: 'claude-code/mock/' + modelId, stream: true, max_tokens: 32,
            metadata: { session_id: 'native-check-' + requests },
            messages: [{ role: 'user', content: 'hi' }],
            tools: [{ name: 'echo', input_schema: { type: 'object' } }],
          }),
        });
        assert.equal(response.status, 200, plan + ' HTTP status ' + response.status);
        const actual = Buffer.from(await response.arrayBuffer());
        assert.ok(actual.equals(wire), plan + ' changed the bytes forwarded to the client');
      }
    } finally {
      await proxy.close();
    }
    const { totals, tokens } = readStats({ env: stateEnv });
    const n = plans.length;
    const actual = { requests, attempts: totals.attempts, successes: totals.ok, errors: totals.errors, pins, input: tokens.input, output: tokens.output };
    const expected = { requests: n, attempts: n, successes: ok ? n : 0, errors: ok ? 0 : n, pins: ok ? n : 0, input: 5*n, output: 3*n };
    const differences = Object.keys(expected).filter(k => actual[k] !== expected[k]);
    if (differences.length) throw new Error(differences.map(k => k + ' expected ' + expected[k] + ', got ' + actual[k]).join(' | '));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  const [root, name, plan] = args;
  const quick = name === '--quick';
  if (!(args.length === 1 || (args.length === 2 && quick) || (args.length === 3 && cases.has(name)))) throw new Error(help);
  if (plan && !plansFor(cases.get(name).wire, false).includes(plan)) throw new Error('Unknown plan or byte offset outside this case.\n' + help);
  const { startProxy } = await import(pathToFileURL(resolve(root, 'src/proxy.js')));
  const { readStats } = await import(pathToFileURL(resolve(root, 'src/opencode.js')));
  let total = 0;
  for (const [label, fixture] of cases) {
    if (plan && label !== name) continue;
    const plans = plan ? [plan] : plansFor(fixture.wire, quick);
    try {
      await check({ startProxy, readStats }, label, fixture, plans);
    } catch (err) {
      throw new Error(label + ' (' + plans.length + (plans.length === 1 ? ' plan) ' : ' plans) ') + err.message);
    }
    total += plans.length;
    console.log(label, plans.length);
  }
  console.log('PASS', total);
}

main(process.argv.slice(2)).catch(err => {
  console.error('FAIL', err.message);
  process.exitCode = 1;
});
