# Replay a native OpenBridge stream

[Português do Brasil](README.pt-BR.md)

Can a truncated stream leave a session pinned to the wrong model? This standalone check reproduces the [OpenBridge #150](https://github.com/d-kavinraja/openbridge/issues/150) accounting bug with a local HTTP proxy, a mock Anthropic provider and synthetic data. It checks the bytes received by the client, attempts, errors, tokens and requests to save the model. It needs no API key or change to OpenBridge dependencies.

## Can one missing byte hide a stop event?

Run from the sse-shatter checkout with Node.js 20 or newer. The example uses the local library and a synthetic Fetch response. You don't need a provider, an OpenBridge checkout or a package install.

```sh
node --test case-studies/last-byte.test.mjs
```

Expect seven passing tests. All responses have HTTP status 200, the text `ação` and a complete `message_stop` JSON object. The reader only dispatches the last event if it receives [a blank line](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation).

| Last bytes on the wire | Drop one byte | Drop two bytes |
| --- | --- | --- |
| LF LF | Interrupted | Outside this test |
| CR CR | Interrupted | Outside this test |
| CRLF CRLF | Dispatched, the final CR still counts | Interrupted |

To see a bug, temporarily replace the body of `sawStop(response)` with `return response.ok;` and rerun. Three tests fail. Replace it with your reader and return a boolean indicating whether it dispatched `message_stop`. Every replay splits the two UTF-8 bytes of `ç`. These tests check dispatch at EOF for a tiny synthetic event sequence. They don't verify provider success, billing, or the full message lifecycle.

[Compare strict weather calls in Python and JavaScript](strict-tools/README.md) to see how two SDKs handle the same missing final byte.

## Can a failed answer reappear in the next request?

The first request gets HTTP 200 and the text `ação`. What matters next is whether the client can reuse its ID. With Node.js 20+ and a trusted local OpenBridge checkout, run from this repository:

```sh
node --test case-studies/continuation.test.mjs
node case-studies/openbridge-continuation.mjs ../openbridge
node case-studies/openbridge-continuation.mjs ../openbridge --all-cuts
```

The first command runs twelve self-tests with a double. The others import the checkout's dispatcher, inject a synthetic Gemini response and try `previous_response_id` through the Responses adapter. Each pair has a fresh in-memory store. No provider account is needed.

For an OpenAI Chat upstream, run `node case-studies/openbridge-continuation.mjs ../openbridge --chat`. Expect 90 pairs, or 2,267 with `--all-cuts` added. The default Gemini run stays the same. The Chat check accepts `finish_reason` or `[DONE]` alone. A text delta followed by EOF, even after a usage update, must fail without saving history. It also checks an explicit error before `[DONE]` and a successful turn with storage disabled.

The same command against [the parent of OpenBridge #274](https://github.com/d-kavinraja/openbridge/commit/9847f082fe41999f6fb4189f924b628cf5dfa571) fails at `LF-eof whole`. Even with the stream in one piece, the adapter reports success without a terminal marker. With [the fix in #274](https://github.com/d-kavinraja/openbridge/pull/274) at [052928d](https://github.com/d-kavinraja/openbridge/commit/052928d6c25a2a05fa7d76a80d33dad726dd9078), all 2,267 pairs passed locally. The input is synthetic and the dispatcher comes from the selected checkout.

The table below covers the default Gemini run.

| First stream | Terminal event | Follow-up |
| --- | --- | --- |
| Text then STOP | `response.completed` | Sends the prior answer once |
| Text then provider error | `response.failed` | Rejects the ID before calling the provider |
| Text then STOP with `store: false` | `response.completed` | Also rejects the ID |

Expect `PASS 45` or `PASS 1290` with every single byte split added. Each count is a pair of requests. Only the first response is fragmented. The check stops at the first mismatch. [OpenBridge 3d19621](https://github.com/d-kavinraja/openbridge/commit/3d19621441c8762ba33f50e66d16bae9f057ddf1) fails at `LF-partial whole`, even with no split. A generic HTTP 400 won't pass the rejection check. The dispatcher must look up the ID and throw its specific missing-history error. This tests an adapter contract, not a live server or persistent database.

## Run against OpenBridge

Run from the sse-shatter root with Node.js 20 or later. Point the command at a trusted local OpenBridge checkout. The script imports code from that checkout. No package install is needed. The [revision tested in PR #211](https://github.com/EwertonLealBR/openbridge/commit/0242390e6ab191a818eaeb3034671e35907cd871) should print `PASS 45` in quick mode. This independent check uses sse-shatter outside OpenBridge.

```sh
node case-studies/openbridge.mjs "../openbridge" LF-truncated whole
node case-studies/openbridge.mjs "../openbridge" --quick
node case-studies/openbridge.mjs "../openbridge"
```

The first command sends one response whose last event lacks its terminating blank line. At [1c339b0](https://github.com/d-kavinraja/openbridge/commit/1c339b02d3dfff3f6055f11efd9bec67db1e4a37), it reports one incorrect success, zero errors and one request to pin the model. A corrected checkout prints `PASS 1`. The HTTP response stays 200 because streaming has already begun.

## Read the results

The quick run checks 45 executions. The full run checks 2,080. They cover three line endings (LF, CRLF and CR), and three endings per style (complete, truncated and explicit error followed by a stop). The quick plans are `whole`, `byte`, `utf8`, `crlf` and `seed:13`. The full run also splits the stream once at each internal byte offset. Some plans produce identical chunks.

For a focused check, replace `LF-truncated whole` with a case and plan such as `CRLF-error split:52`. Run `node case-studies/openbridge.mjs --help` for the syntax. Failures exit with code 1. Byte checks run per plan. Accounting totals are compared per case after the proxy closes. Rerun a single plan to isolate a discrepancy.

The proxy uses loopback, temporary state and an intercepted model selection callback. Each case removes its own temporary directory. This exercise covers native SSE only. It does not test a live provider, a real session write, or the translated and serve routes. Keep it outside OpenBridge's source tree.
