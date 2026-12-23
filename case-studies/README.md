# Replay a native OpenBridge stream

[Português do Brasil](README.pt-BR.md)

Can a truncated stream leave a session pinned to the wrong model? This standalone check reproduces the [OpenBridge #150](https://github.com/d-kavinraja/openbridge/issues/150) accounting bug with a local HTTP proxy, a mock Anthropic provider and synthetic data. It checks the bytes received by the client, attempts, errors, tokens and requests to save the model. It needs no API key or change to OpenBridge dependencies.

## Run a single case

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
