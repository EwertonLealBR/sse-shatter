# Two complete calls, one missing event

[Português do Brasil](README.pt-BR.md)

A weather tool gets two cities. Both argument objects parse and the stop reason is `tool_use`. Remove the final line feed and the [SSE reader](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation) never dispatches `message_stop`, even though the JSON is still there.

For [strict client tools on the Messages API](https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use#streaming-strict-tool-calls), wait for both `message_stop` and `stop_reason: tool_use`. Discard calls on an error. This example observes synthetic responses without registering functions, using credentials or connecting to a provider.

## Try it from the repository root

With Node.js 20 or later, run `node --test case-studies/strict-tools/cases.test.mjs`. The two tests check eight endings delivered whole, split inside accented characters and byte by byte. No SDK needed.

| Case | What the reader sees |
| --- | --- |
| complete | Both calls closed, tool_use, message_stop. Only this control meets the two conditions. |
| closed-limit | Both calls closed, max_tokens, message_stop. |
| open-limit / open-schema | The second call is incomplete. A limit or a schema failure precedes message_stop. |
| open-error | An error interrupts the second call. |
| eof-in-input | The second call cuts off inside a string, with no reason. |
| eof-before-stop / eof-in-stop | Both calls closed, tool_use, then EOF before or inside the final event. |

## Compare two SDKs (optional)

Use an isolated checkout with the SDK you want to test already installed. Run either command from the repository root. The SDKs are optional and outside the package dependencies.

```sh
node case-studies/strict-tools/emit.mjs | python -I -B case-studies/strict-tools/read_sdk.py
node case-studies/strict-tools/read-sdk.mjs
```

Look at the `complete` and `eof-in-stop` rows. In Python with anthropic 0.73.0 or 2.23.0, `get_final_message()` returned identical data on those rows. Only the complete one ended in `message_stop`. In JavaScript with @anthropic-ai/sdk 0.129.0 or 0.133.0, `finalMessage()` rejected the cut response. These are version-specific observations. A real transport can also raise an exception before EOF.

To test another reader, pipe the output of `emit.mjs` into it. Each JSON line carries an id, a plan and a list of Base64 chunks. Decode chunks independently to bytes and pass them in order to a fresh stream for each line. Keep the event sequence alongside the final object. The optional readers check the observed behavior and never execute a tool.
