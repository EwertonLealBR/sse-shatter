// Use the optional eventsource-parser adapter with the bundled text cases.
import { checkText } from 'sse-shatter/text';
import parse from './eventsource-parser.mjs';

function read(format, chunks) {
  const deltas = [];
  for (const { data } of parse(chunks)) {
    if (format === 'chat' && data === '[DONE]') break;
    const frame = JSON.parse(data);
    if (format === 'messages' && frame.type === 'message_stop') break;
    const text = format === 'chat' ? frame.choices?.[0]?.delta?.content
      : frame.type === 'content_block_delta' ? frame.delta?.text : undefined;
    if (typeof text === 'string') deltas.push(text);
  }
  return deltas;
}

for (const format of ['chat', 'messages']) {
  const report = await checkText(read, format);
  console.log(format, JSON.stringify(report));
  if (report.failed) process.exitCode = 1;
}
