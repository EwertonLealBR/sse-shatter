import assert from 'node:assert/strict';
import test from 'node:test';
import { checkContinuation } from './continuation.mjs';

// A deliberately small double. The checkout example exercises the actual protocol adapters.
function fake({ saveFailure, forgetSuccess, repeat, rejectAll, wrongId, unrelated, retry, ignoreOptOut, acceptEof } = {}) {
  return async ({ body, res, stateStore, fetchImpl, provider }) => {
    const prior = body.previous_response_id;
    if (prior && (rejectAll || !stateStore.get(prior))) {
      if (retry) await fetchImpl('https://example.invalid', { body: '{}' });
      throw Object.assign(new Error(unrelated ? 'bad model' : 'unknown previous_response_id'), { statusCode: 400 });
    }
    const contents = prior && !forgetSuccess ? [{ role: 'model', parts: [{ text: 'ação' }] }] : [];
    const chat = provider.compat === 'openai-chat';
    const messages = contents.map(m => ({ role: 'assistant', content: m.parts[0].text }));
    const reply = await fetchImpl('https://example.invalid', { body: JSON.stringify(chat ? { messages } : { contents }) });
    const wire = await reply.text();
    const failed = wire.includes('"error"') || (chat && !acceptEof &&
      !wire.includes('[DONE]') && !wire.includes('"finish_reason":"stop"'));
    const id = prior ? 'next' : 'first';
    const send = obj => res.write('data: ' + JSON.stringify(obj) + '\n\n');
    send({ type: 'response.created', response: { id } });
    send({ type: 'response.output_text.delta', delta: 'ação' });
    const status = failed ? 'failed' : 'completed';
    const end = { type: 'response.' + status, response: { id: wrongId ? 'other' : id, status } };
    send(end);
    if (repeat) send(end);
    if ((!failed || saveFailure) && (ignoreOptOut || body.store !== false)) stateStore.set(id, true);
    res.end();
    return { ok: !failed, status: 200 };
  };
}

test('failed stream, successful stream and opted-out storage all exercise a follow-up', async () => {
  assert.equal(await checkContinuation(fake()), 45);
});

test('Chat supports either marker and rejects an unmarked EOF even after usage', async () => {
  assert.equal(await checkContinuation(fake(), false, 'openai-chat'), 90);
  await assert.rejects(checkContinuation(fake({ acceptEof: true }), false, 'openai-chat'), /LF-eof whole: terminal status/);
  await assert.rejects(checkContinuation(fake(), false, 'unknown'), /unknown protocol/);
});

test('Chat verifies the previous answer and never resumes a failed or opted-out turn', async () => {
  for (const [flag, reason] of [
    ['forgetSuccess', /LF-finish whole: missing or duplicated history/],
    ['saveFailure', /LF-eof whole: unexpected history write/],
    ['retry', /LF-eof whole: side effect on refused turn/],
    ['ignoreOptOut', /LF-private whole: unexpected history write/],
  ]) {
    await assert.rejects(checkContinuation(fake({ [flag]: true }), false, 'openai-chat'), reason);
  }
});

for (const [flag, reason] of [
  ['saveFailure', 'unexpected history write'],
  ['forgetSuccess', 'missing or duplicated history'],
  ['rejectAll', 'successful turn refused'],
  ['repeat', 'terminal event count'],
  ['wrongId', 'response identity'],
  ['unrelated', 'unrelated rejection'],
  ['retry', 'side effect on refused turn'],
  ['ignoreOptOut', 'unexpected history write'],
]) {
  test('detects ' + flag, async () => {
    await assert.rejects(checkContinuation(fake({ [flag]: true })), new RegExp(reason));
  });
}

test('does not print an exception supplied by an adapter', async () => {
  await assert.rejects(checkContinuation(async () => { throw new Error('private'); }),
    e => !e.message.includes('private') && e.message.includes('LF-complete whole'));
});
