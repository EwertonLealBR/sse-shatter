// Optional. Run with an existing @anthropic-ai/sdk installation.
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { samples } from './cases.mjs';

for (const { id, plan, chunks } of samples()) {
  const client = new Anthropic({
    apiKey: 'offline', baseURL: 'https://mock.invalid', maxRetries: 0,
    fetch: async () => new Response(new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }), { headers: { 'content-type': 'text/event-stream' } }),
  });
  const stream = client.messages.stream({
    model: 'mock', max_tokens: 128, messages: [{ role: 'user', content: 'Weather?' }],
    tools: [{ name: 'weather', strict: true, input_schema: {
      type: 'object', additionalProperties: false, required: ['city', 'units'],
      properties: { city: { type: 'string' }, units: { type: 'string' } },
    } }],
  });
  let last;
  stream.on('streamEvent', event => { last = event.type; });
  if (id.startsWith('eof-')) {
    await assert.rejects(stream.finalMessage(), /stream ended without producing a Message/);
    assert.notEqual(last, 'message_stop');
    console.log(id, plan, 'missing final event');
  } else if (id === 'open-error') {
    await assert.rejects(stream.finalMessage(), { type: 'overloaded_error' });
    console.log(id, plan, 'overloaded_error');
  } else {
    const message = await stream.finalMessage();
    assert.equal(last, 'message_stop');
    assert.equal(message.stop_reason === 'tool_use', id === 'complete');
    console.log(id, plan, last, message.stop_reason, message.content.length);
  }
}
