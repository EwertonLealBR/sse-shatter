# Contributing to sse-shatter

English and Portuguese reports are welcome. Relatos e contribuições em português são bem-vindos.

## Reproduce a defect

Use Node.js 20 or newer. A checkout contains everything required. Start with the passing reader, then try the broken reader. The last command should return exit code 1.

```sh
npm test
node examples/ci.mjs
node bin/cli.js check examples/broken.mjs --isolate
```

For a report, share the Node version, package version or commit, synthetic fixture, exact command, expected events and the diagnostic object. If file bytes matter, represent CR, LF and non-ASCII bytes explicitly in a small JavaScript test. If an upgrade changed a seed, include the expected chunk sizes.

Never attach real model traffic, authorization headers, keys, customer content or internal file paths. `emit` exports recoverable bytes. Recreate a failing example with invented values first. Check examples and third-party adapters for their own logging. Run adapters only from a trusted source.

## Useful contributions

* **Two-boundary failures.** The [pair tests](test/pairs.test.js) cover an empty read between CR and LF. If your reader fails only with three nonempty chunks, include a synthetic input and the exact `pair:A,B` that fails. Check whether either cut alone also fails.
* **Incremental delivery.** The [delivery example](examples/delivery.mjs) assumes sequential reads. If your SDK reads ahead, share a synthetic case that distinguishes a bounded read-ahead from buffering until EOF. Describe when the first callback should run and how to test it without a wall-clock threshold.
* **Another language.** Compare your reader with the [Go test](examples/replay_test.go) or the [Rust cases](examples/rust-replay.mjs). Include the original chunk boundaries and the event data delivered before any optional flush at EOF. Avoid new runtime dependencies in the Node package.
* **Field behavior.** Add a minimal regression for a behavior that differs across readers. Cite the [HTML event interpretation rules](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation) and explain the difference between framing and JSON validity.

## Review checklist

Split reads followed by a disconnect are covered by [the prefix tests](test/disconnect.test.js). Use `prefix:117@split:52` on the delta fixture to reproduce that case.

1. Keep a change focused. Add a failing test that describes the defect before the fix.
2. Preserve dispatch order, repeated seed results, arbitrary bytes and the no-payload diagnostic boundary.
3. For option changes, cover the library, TypeScript declarations, CLI, examples and both README files.
4. Run `npm test`, `node examples/ci.mjs` and `npm pack --dry-run --offline --ignore-scripts`. Check the file list for unexpected artifacts.
5. Document any changes to replay compatibility, supported Node versions or execution cost.

Keep the harness usable offline. No upstream account, API key or live provider response is required to contribute.
