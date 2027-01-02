# sse-shatter

[Português do Brasil](README.pt-BR.md) · [Examples](examples/) · [Contributing](CONTRIBUTING.md)

Find the byte that breaks your Server-Sent Events reader. Run the same response through **your parser** as one buffer, every byte separately, seeded fragments or a disconnected stream. Replay a failure without an API key, a server or a captured customer conversation.

**Node.js 20+ · ESM · zero dependencies · offline**

**[Try the interactive byte lab](https://ewertonlealbr.github.io/sse-shatter/#en-52)** · [Compare byte 53](https://ewertonlealbr.github.io/sse-shatter/#en-53)

Move the cut from byte 52 to 53. The recovered letter changes without changing a single input byte. Share the URL to replay that cut, or open [docs/index.html](docs/index.html) offline.

Select **Download JSON** in the [online lab](https://ewertonlealbr.github.io/sse-shatter/#en-52) to get the same two Base64 chunks as `sse-shatter emit --fixture delta --case split:52`. The full 140-byte stream splits into 52 and 88 bytes. The Python and Node examples on the page follow the selected cut and run without installing a package. They compare decoded text before SSE parsing.

## Use it in your tests

With Node.js 20+ and an existing npm project, install the GitHub release as a dev dependency. No registry account needed.

```sh
npm install --save-dev --ignore-scripts https://github.com/EwertonLealBR/sse-shatter/releases/download/v0.8.0/sse-shatter-0.8.0.tgz
node --input-type=module -e "import { replay } from 'sse-shatter'; console.log(replay('ç', 'byte').length)"
```

Expect `2`, one chunk per UTF-8 byte. Use [probe](#check-the-text-your-application-actually-receives) to check the final text or [probeDelivery](#does-the-first-event-arrive-before-the-next-read) to check when events arrive. Both are available from `sse-shatter/probes` with TypeScript declarations. They run offline with your local reader. The CLI examples below use a source checkout.

In an npm project with a direct install, run `node node_modules/sse-shatter/examples/ci.mjs` to check the bundled reader on all five fixtures. This does not test your parser. To test yours, run `npm exec --offline -- sse-shatter check ./reader.mjs --all-cuts` with a trusted local adapter. With 0.7.0, use a separate options object per concurrent `check()` call. Changing `events` or `isolate` before a check completes can change its verdict.

**Bytes from an iframe or test environment.** Starting with 0.7.2, pass a `Uint8Array` from another window directly to `reference`, `replay` or `check`. Only bytes inside the view count toward the 65,536-byte limit. With 0.7.1, copy the view in the receiving window first using `new Uint8Array(view)`.

**TypeScript and Fetch.** Each replay chunk owns its bytes. Pass a chunk directly to `new Response(chunk)` or `new Blob([chunk])`, even when the original view uses shared memory. To test decoding across reads, feed the chunks in order to the same reader. Combining them first hides the boundary you want to test.

## Reproduce a lost character

Run these commands from a checkout. No install step is needed.

```sh
node bin/cli.js check examples/broken.mjs --isolate
```

The included broken reader decodes each chunk separately. It passes the whole-buffer case and fails the next one. The command **intentionally exits 1**.

```text
FAIL {"ok":false,"checked":2,"case":"utf8","chunks":8,"reason":"value","index":0,"field":"data","offset":10,"isolation":{"checked":1,"match":"split:52"}}
Replay with the same input and adapter. Replace generator flags with --case split:52
```

In the synthetic `delta` fixture, byte 52 lands between the two UTF-8 bytes of `ç` in `ação`. The first chunk ends in `C3` and the next starts with `A7`. The comparison pinpoints the affected character at offset 10 **inside the first event's data**. The offset counts UTF-16 code units, while the replay uses bytes from the start of the stream.

```sh
node bin/cli.js check examples/streaming.mjs --case split:52
node bin/cli.js check examples/streaming.mjs --all-cuts
node bin/cli.js check examples/web.mjs --events --fixture edges --all-cuts
```

Expected results are `PASS 1 case`, `PASS 291 cases` and `PASS 229 cases`. The working [incremental reader](examples/streaming.mjs) preserves decoder state and flushes once at the end. The [Web Streams example](examples/web.mjs) uses a local `Response` and `TextDecoderStream`.

## Check the text your application actually receives

An SDK can finish normally after silently dropping an event. [Run this example](https://github.com/EwertonLealBR/sse-shatter/blob/main/test/provider.test.mjs) from a checkout with Node.js 20 or later.

```sh
node --test test/provider.test.mjs
```

The example sends two deltas, `Olá ` and `ação`, followed by `[DONE]`. A reader that parses each network chunk separately loses text at 115 of 134 possible single cuts. These are all positions in one synthetic response, not a production failure rate. The same fixture reproduced [a split-event bug in a provider](https://github.com/Helicone/ai-sdk-provider/pull/29).

Save this in your project as a `.mjs` file and point the second import at your reader.

```js
import { probe } from 'sse-shatter/probes';
import { readText } from './my-app.mjs';

const result = await probe(response => readText(response));
console.log(result);
if (!result.ok) process.exitCode = 1;
```

[The probe](examples/provider.mjs) hands your reader a fresh Fetch `Response` on each call. Return the assembled text as a string or promise. Pass the response directly to your local reader, without making a network request. A bad whole response stops the test at `first: 'whole'`. Otherwise it runs every single cut and reports the first failure and total count. Only the final text is compared. Use the parser checks below for event order, IDs and disconnects.

In this checkout, `probe`, `probeJsonLines` and the completion example also support [Fetch byte streams](https://fetch.spec.whatwg.org/#concept-http-network-fetch) with `response.body.getReader({ mode: 'byob' })`. Each pull supplies one planned chunk. A smaller buffer can split it further. A minimum read size above one or a wider typed array can combine chunks. To observe the planned cuts, use a large `Uint8Array` and the default minimum. Read the returned view, since the supplied buffer is transferred.

## Can one JSON event span two data lines?

Cut right after `data: {"a":1,\n`. The next read starts with `data: "b":2}\n\n`. A reader that treats the end of the first chunk as a blank line tries to parse half an object. The reverse case matters too. Even a complete JSON object needs a blank line for [SSE dispatch](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation).

Use Node.js 20+ and sse-shatter 0.6.0 or later. The package includes this helper and its TypeScript declarations. Point the second import at your SDK reader. It receives a fresh Fetch `Response` and should return an iterable or async iterable of decoded objects, optionally wrapped in a promise.

```js
import { probeJsonLines } from 'sse-shatter/json-lines';
import { readObjects } from './my-reader.mjs';

const report = await probeJsonLines(response => readObjects(response));
console.log(report);
if (!report.ok) process.exitCode = 1;
```

The 230 offline checks cover LF, CRLF and CR, each in one chunk, at every single cut and byte by byte. Each failing group reports the first layout, its reason and the total failures. If your SDK intentionally flushes at EOF, inspect `no-blank-line` separately from `multiline`.

In the [Portkey SDK reproduction](https://github.com/Portkey-AI/portkey-node-sdk/pull/291), `response => new Stream(response)` first threw at `split:14` on LF. The original reader (`f750316`) differed in 67 layouts, and the proposed change (`e72c3dd`) passed all 230. These counts describe two synthetic inputs.

## Is that error in a data field?

Try [six portable JSON cases](https://github.com/EwertonLealBR/sse-shatter/blob/main/case-studies/error-fields.json) in any language. A line like `: data: {"error":"demo"}` is a [comment](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). Looking for `data:` anywhere in a line can report a fake error. Parsing each data line separately can miss a real one.

Encode each `wire` as UTF-8. Compare the dispatched payload strings with `data` **before** parsing JSON. An event can span two data lines with a comment in between. The expected payload has one LF between the values even when the wire uses CRLF.

From a checkout, run `node --test case-studies/error-fields.test.mjs`. To test your reader, replace `parse(chunks)` in that test with a function returning an array of strings. The seven tests include a deliberately broken pattern as a control.

## Did the stream finish successfully?

Run `node --test test/completion.test.mjs` from a checkout. All three synthetic responses contain `ação`, but in this bridge an `error` followed by `message_stop` is still a failure. Only `end_turn` followed by `message_stop` completes the message. EOF after `content_block_stop` means it was interrupted.

Import `probeCompletion` from [examples/completion.mjs](examples/completion.mjs) and call `await probeCompletion(read)`. Your async `read(response)` gets a fresh local Fetch response for each ending, whole and split inside UTF-8 characters. Return `{ text, status }` with status `complete`, `failed` or `interrupted`. For `failed`, also return `errorType: 'invalid_request_error'`.

## Does the first event arrive before the next read?

Try [this two-read case](https://github.com/mastra-ai/mastra/issues/34058#issuecomment-7909434171) with a sequential reader. The first read ends in `\r\r`, enough to dispatch event 1. The second starts with the matching LF and carries event 2. A reader that buffers until EOF can return the right values and still leave the user waiting.

From a checkout, run `node --test test/delivery.test.mjs`. To try your reader, save this in your project and adapt the second import.

```js
import { probeDelivery } from 'sse-shatter/probes';
import { read } from './my-reader.mjs';

const result = await probeDelivery(read);
console.log(result);
if (!result.ok) process.exitCode = 1;
```

Return a promise from `read({ stream, onChunk })` that settles after consuming the stream. Call `onChunk` with each parsed JSON object. [The probe](examples/delivery.mjs) reports the callback count before each pull, including the pull that closes the stream. Expect `beforePull: [0, 1, 2]`. A buffered reader can give `[0, 0, 0]` with `received: 2`. This checks order without timers. Readers that prefetch, tee or batch callbacks need a different contract.

If your reader can pull one chunk ahead, run `node --test examples/read-ahead.test.mjs`. Replace `oneAhead` in the [example](examples/read-ahead.test.mjs) with your reader. With one complete event per chunk, the first callback must run before the third pull and at least three before the closing pull. The control delivers the same four values after EOF and fails the timing check.

## Which ID survives a disconnect?

A message arrives with ID `42`. The next block is just `id: 7\n\n`. The message still has ID `42`, but the next request needs ID `7`. Stop one byte earlier and the cursor must still be `42`. Comparing dispatched messages alone misses this [failure mode](https://github.com/bhouston/axios-eventsource/issues/113).

From a checkout, run `node --test test/reconnect.test.mjs`. The new probe is absent from the 0.8.0 archive. To test your own reader, adapt the last import.

```js
import { replay } from 'sse-shatter';
import { probeReconnect, reconnectCases } from 'sse-shatter/probes';
import { read } from './my-reader.mjs';

const result = await probeReconnect(read);
if (!result.ok) {
  console.error(result);
  const chunks = replay(reconnectCases[result.fixture], result.case);
  await read(chunks);
  process.exitCode = 1;
}
```

Start each `read(chunks)` with an empty cursor. After EOF return `{ events: [{ id, data }], lastEventId }` or a promise for it. Use the actual cursor your client would send. Use strings, including `''` for an empty cursor. The [four fixtures](examples/reconnect.mjs) cover ID-only updates, resets with and without a colon, and IDs containing NUL.

The probe stops at the first failure. Each stream runs whole, byte by byte, at every single split and as every shorter prefix in one piece (238 reads on success). It checks reader state only. Test HTTP headers, retries and reconnects separately.

<a id="replay-28-text-cases-in-any-language"></a>

## Replay text cases in any language

[Download the fixtures](examples/text-cases.json). A reader can decode every byte correctly and still drop a whole event if it only looks for `data: ` with a space. Try `chat.compact`, which has no space, and `chat.one-lf`, which has no terminating blank line.

If your reader only handles Chat Completions, run just the 20 chat cases. With Node.js 20+ and sse-shatter 0.7.0 installed, save this as `check.mjs` and run `node check.mjs`.

```js
import { checkText, readExample } from 'sse-shatter/text';

const report = await checkText(readExample, 'chat');
if (report.failed) throw new Error(JSON.stringify(report.first));
console.log(report.checked); // 1495
```

Replace `readExample` with your own sync or async function that accepts `(format, chunks)`. Return the individual text deltas in order. Use `'messages'` for the 14 Messages cases (1,501 checks). If a test fails, the report identifies the case and byte plan without printing your text. The helper loads fixtures from disk in Node.

**Async Python reader (3.10+, standard library).** Save [check_text.py](examples/check_text.py) and [text-cases.json](examples/text-cases.json) together using **Download raw file** on GitHub. Save this as `smoke.py` beside them and run `python -B smoke.py`. No Node or checkout required.

```python
import asyncio
from check_text import check_text_async, read_example

async def stream(fmt, chunks):
    for delta in read_example(fmt, chunks):
        yield delta

report = asyncio.run(check_text_async(stream, "chat.bom"))
print(report)
if report["failed"]:
    raise SystemExit(1)
```

Expect 52 checks and zero failures. Replace `stream` with your async generator or a coroutine returning a list of text deltas. Feed each chunk to the same reader within a plan and start fresh for the next plan. Inside an existing event loop, use `await check_text_async(stream, "chat.bom")`. The check compares final deltas in order. It does not measure arrival time.

In a checkout, both commands below also accept `chat`, `messages` or a single case ID. The CLI prints a summary. Omit the selector to run all 34 cases.

```sh
node examples/check-text.mjs
python -I -B examples/check_text.py
```

Expect `{"checked":2996,"failed":0}`. Add `--broken chat.utf8` to either command for a deliberate failure. Of 74 single cuts, eight split a character. Reading byte by byte fails too. The whole buffer passes. These are synthetic cases, not a production error rate.

Run either command with `chat.u2028` and then `chat.u2028-escaped`. Your reader should emit the same two deltas in both cases. If only the escaped case passes, check how you split lines. Python’s `str.splitlines()` also splits on U+2028, U+2029 and U+0085 inside a JSON string. [SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream) uses only CR, LF or CRLF. Try the same pairs with `chat.u2029` and `chat.u0085`.

### Find and replay one failing cut

Use 0.8.0 or later for this section. In 0.7.2, JavaScript silently ignores the third argument to `checkText`. Check that `report.checked === 1` when replaying a single split. The Python example now stops parsing events at `message_stop`, just like the Node example.

If the first failure says `byte`, try just the two-chunk splits. From this checkout, either reader can replay the other's result. Both demonstrations intentionally exit with code 1.

```sh
node examples/check-text.mjs --broken --plan splits chat.utf8
python -I -B examples/check_text.py --broken --plan split:45 chat.utf8
```

The first command tries 74 cuts. The first of eight failures is `split:45`. The second command runs just that cut. The first 45 bytes end inside the **ó** in **diagnóstico**, leaving 30 bytes for the second read. Remove `--broken` to check the reference reader.

For your own reader, use `await checkText(read, 'chat.utf8', 'splits')` or `await check_text_async(read, "chat.utf8", plan="splits")`. In synchronous Python use `check_text` with the same arguments. Pass the reported case ID and plan to repeat the failure. A plan requires one exact ID. Use `whole`, `byte`, `splits` or `split:N` with two nonempty chunks. Omit the plan for the original full check.

- Encode each `wire` as UTF-8, preserving all line endings and U+FEFF characters. Start a fresh reader for each run. Feed it all bytes at once, one byte at a time, then as two chunks at each interior byte offset.
- Pass the `format` (`chat` or `messages`) and chunks to your reader. Compare the ordered list of emitted text fragments with `deltas`, including the empty list. In [JavaScript](examples/check-text.mjs), call `await checkText(read, 'chat.compact')`. In [Python 3.10+](examples/check_text.py), call `check_text(read, 'chat.compact')`. Omit the ID to run all cases.
- These are minimal [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events/) and [Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) fragments for framing tests. An SDK may require additional lifecycle events. The expected text follows [SSE dispatch rules](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). Remove one leading BOM, join consecutive data fields with LF and discard an unfinished event at EOF. An application may separately report a truncated response.

The included Node readers handle the leading BOM explicitly to avoid [a split decoding issue](https://github.com/nodejs/node/issues/67561). `double-bom` and `embedded-bom` check that a second or internal U+FEFF survives decoding. If only `double-bom` fails, check whether both the decoder and the SSE parser strip the first BOM. If the parser already does this, preserve the BOM in the decoder with `new TextDecoder("utf-8", { ignoreBOM: true })`.

## Test a real SSE library

The [optional eventsource-parser adapter](examples/eventsource-parser.mjs) preserves UTF-8 decoder state and the last event ID across callbacks. Try it in a clean checkout with Node 22.12+:

```sh
npm install --ignore-scripts --no-save --no-package-lock eventsource-parser@4.1.3
node bin/cli.js check examples/eventsource-parser.mjs --events --fixture delta --all-cuts
node examples/check-eventsource-text.mjs
```

The [second script](examples/check-eventsource-text.mjs) checks the decoded text against both formats, including split and double BOMs. Expect zero failures for each.

The delta fixture runs 291 checks. Repeat with `tool`, `edges`, `cutoff` and `malformed` for 1,157 checks in total. Only this example needs the external library. An SSE event can carry invalid JSON without breaking the transport.

## Bring your parser

Create a trusted local ES module with a default function. Each invocation receives a fresh array of `Uint8Array` chunks. Return an array of dispatched `data` strings, synchronously or through a promise, in arrival order. Start a fresh reader each time. The adapter below is a sketch for a callback-based text parser. Substitute your own factory and finish method.

```js
import { createReader } from './my-reader.mjs';

export default function parse(chunks) {
  const out = [];
  const reader = createReader(event => out.push(event.data));
  const decoder = new TextDecoder();
  for (const chunk of chunks) reader.feed(decoder.decode(chunk, { stream: true }));
  reader.feed(decoder.decode());
  reader.finish();
  return out;
}
```

If the production reader accepts bytes, pass chunks straight to it and test its own decoder. To check metadata, pass `--events` and return objects with string fields `{ data, event, id }`. The default event name is `message`. The last valid ID carries over until reset and starts as an empty string.

```sh
node bin/cli.js check my-adapter.mjs --fixture tool --seed 7 --trials 40 --json
node bin/cli.js check my-adapter.mjs --file my-synthetic.sse --isolate
```

Use a reader at the SSE layer before JSON parsing or provider-specific handling of `[DONE]`. Feed it a small fixture with known events. An empty or unframed file may legitimately yield zero events.

## A CI test in JavaScript

The following works as an `.mjs` file at the repository root using the package's self-reference. See [examples/ci.mjs](examples/ci.mjs) for the complete fixture loop.

```js
import assert from 'node:assert/strict';
import { check, fixture, reference, replay } from 'sse-shatter';
import parse from './examples/streaming.mjs';

const wire = fixture('delta');
const result = await check(parse, wire, { allCuts: true, isolate: true });
assert.ok(result.ok, JSON.stringify(result));

assert.equal(reference(wire).length, 3);
assert.deepEqual(replay(wire, 'split:52').map(chunk => chunk.length), [52, 88]);
```

Run `npm test` to verify the library and CLI. Run `node examples/ci.mjs` to check all five fixtures. To use a checkout from another local project, add its directory as a local development dependency. No registry release is required.

## Select a case

`check(parser, input, options)` accepts a string or `Uint8Array`. It stops at the first failure. The default suite runs `whole`, `utf8`, `crlf`, `byte`, then eight seeds starting at 42. Different plans can produce identical boundaries for a given input. `checked` counts invocations, excluding isolation probes.

| Plan | What reaches the adapter |
| --- | --- |
| `whole` | One buffer, or an empty array for empty input |
| `utf8` | A boundary before each UTF-8 continuation byte |
| `crlf` | A cut inside every CRLF pair |
| `byte` | One byte at a time |
| `seed:N` | Repeatable 1–32 byte chunks, last chunk may be shorter |
| `split:N` | Two chunks separated after N bytes, 0 < N < byte length |
| `pair:A,B` | Three reads ending at byte offsets A, B and the end. 0 ≤ A ≤ B ≤ byte length. Equal offsets keep an empty read. |
| `prefix:N` | Only the first N bytes, 0 ≤ N < byte length, then EOF |
| `prefix:N@split:K` | Two reads, then EOF. Read K bytes and then N−K bytes, with 0 < K < N < byte length. |

Try a disconnect after the first event with a split inside `ç`. The two reads deliver 52 and 65 bytes. The reader should emit the first event exactly once and discard the unfinished second one. This plan is explicit only. Default searches and `--all-cuts` keep the same cost and case counts.

```sh
node bin/cli.js check examples/web.mjs --fixture delta --events --case prefix:117@split:52
node bin/cli.js emit --fixture delta --case prefix:117@split:52
```

| CLI | Library | Behavior |
| --- | --- | --- |
| `--case split:52` | `only: 'split:52'` | Run exactly one plan. Omit seed, trials, allCuts and allPairs. |
| `--seed N` | `seed: N` | First unsigned 32-bit seed, subsequent seeds increment with wraparound |
| `--trials N` | `trials: N` | 0–256 seeded runs in addition to the four basic plans |
| `--all-cuts` | `allCuts: true` | Add every single split and every shorter prefix, including zero |
| `--all-pairs` | `allPairs: true` | Replace the default suite with all pairs of byte offsets, including the ends (160 bytes max) |
| `--isolate` | `isolate: true` | Try up to 64 individual boundaries from a failing multi-cut plan |
| `--events` | `events: true` | Also compare event names and persistent IDs |
| `--json` | result object | One machine-readable report for a completed check |

Isolation looks for the same diagnostic signature, including position when available. It cannot prove a root cause or find every combination of cuts. For a thrown exception, only the category survives redaction. If no single cut matches, replay the original case. Keep the same package version, input bytes, adapter and event mode.

### Can an empty read turn one event into two?

In the [regression test](https://github.com/EwertonLealBR/sse-shatter/blob/main/test/pairs.test.js), a reader forgets a CR when an empty chunk arrives before the LF. Every single cut passes. With `pair:7,7`, it treats the LF as a blank line and splits one multiline event into two.

From a source checkout, try the fixed reader on the same bytes.

```js
import { check, replay } from 'sse-shatter';
import parse from './examples/streaming.mjs';

const wire = 'data:a\r\ndata:b\n\n';
console.log(await check(parse, wire, { allPairs: true })); // { ok: true, checked: 153 }
console.log(replay(wire, 'pair:7,7').map(chunk => chunk.length)); // [7, 0, 9]
```

Use `node bin/cli.js check examples/streaming.mjs --all-pairs` for the built-in delta fixture. Run this sweep separately from seeds, trials, single cuts or an explicit case. For N bytes it tries (N + 1)(N + 2)/2 layouts, up to 13,041 adapter calls. An explicit `--case pair:A,B` also works with larger inputs up to the usual 65,536 bytes. Preserve empty chunks when replaying. This checks final events only.

### Does a second byte order mark change the next event?

Download [six UTF-8 cases](examples/bom-cases.json). [SSE removes a single leading BOM](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). In `after-event`, the marker after event A belongs to the next field name. That field is ignored. Splitting just before it must still give A and C. See [this Python SDK report](https://github.com/friendliai/friendli-python/issues/116#issuecomment-7993404194).

Run the following in Python with your own `read(chunks)` returning a list of event data strings. Start a fresh reader per call, feed all three byte strings in order, then signal EOF. The six cases cover 2,571 layouts. No Node install is required.

```python
import json
from pathlib import Path

for case in json.loads(Path("bom-cases.json").read_text(encoding="utf-8")):
    wire = case["wire"].encode("utf-8")
    for a in range(len(wire) + 1):
        for b in range(a, len(wire) + 1):
            chunks = [wire[:a], wire[a:b], wire[b:]]
            if read(chunks) != case["data"]:
                raise AssertionError((case["id"], a, b))
```

### Supply synthetic data

| `--fixture` | Exercises |
| --- | --- |
| `delta` (default) | CRLF, multiple languages, emoji, multiline JSON and `[DONE]` |
| `tool` | Escaped JSON fragments that become arguments only after reassembly |
| `edges` | BOM, CR-only lines, empty data, inherited IDs, NUL and an unfinished tail |
| `cutoff` | Complete event followed by a partial event |
| `malformed` | Valid SSE framing containing concatenated JSON values |

Supply `--file path` instead of `--fixture` to preserve local bytes. Input is limited to 65,536 bytes. `--all-cuts` is quadratic and limited to 2,048 bytes. It covers every *single* boundary and shorter prefix, without enumerating arbitrary partitions or prefix/partition combinations.

For a non-JavaScript client, export one plan as a JSON object with a `case` and an ordered `chunks` array of base64 strings. Decode each item separately, feed it to the reader, then signal EOF.

```sh
node bin/cli.js emit --fixture delta --case split:52
```

Try the [Python 3 example](examples/replay.py) from a checkout. Only this example needs Python, and it uses the standard library.

```sh
node bin/cli.js emit --fixture delta --case split:52 | python3 examples/replay.py
```

The cut splits the two bytes of `ç` in `ação`. Decoding each chunk separately replaces each half with `U+FFFD`. A single incremental decoder carries the first byte into the next read. The example flushes it once at EOF, checks the word and prints these two lines without parsing SSE or printing the stream.

```text
Independent decoding: two replacement characters
Incremental decoding: OK
```

The Python example also verifies the first chunk length and the bytes around the split. A label such as `split:52` alone cannot establish the cut. To run the optional integration tests with Python 3.10+ and Node.js 20+, use

```sh
python3 -I -B -m unittest discover -s test -p 'test_python_replay.py' -v
```

On Windows, substitute `python` for `python3`. The test covers adjacent cuts, a mislabeled offset and a truncated final character. This example checks a synthetic boundary and does not authenticate arbitrary stream contents.

### Replay a disconnect in Go

How many events should a reader return when the second JSON object is complete but the stream ends before the blank line? Run the [Go test](examples/replay_test.go) from a checkout with Node.js 20+ and Go 1.20+.

```sh
go test -v examples/replay_test.go
```

| Plan on the synthetic `delta` fixture | Expected data events |
|---|---|
| `prefix:122@split:52` | Only the first |
| `prefix:124@split:52` | Both JSON events |
| `split:52` or `byte` | Both JSON events and `[DONE]` |

The extra two bytes are the CRLF that dispatches the second event. The test calls `emit`, decodes each base64 chunk into a separate byte slice and feeds them to `io.MultiReader`. A large read still stops inside `ç` at byte 52. Replace `readData` with your own reader returning the raw data strings. The sample handles just this fixture, including the LF between the two data fields of the second event.

### Replay the same reads in Rust

Generate a small Rust module once with [the exporter](examples/rust-replay.mjs). Choose a new file. Existing files are never replaced. The module needs only the Rust standard library, so your tests can run without Node.

```sh
node examples/rust-replay.mjs delta.rs
```

In a project with a direct npm install of 0.7.2 or later, use `node node_modules/sse-shatter/examples/rust-replay.mjs delta.rs` instead.

Put the file beside your test module. This example uses the parser from [Goodput](https://github.com/goodput-dev/goodput/pull/29). Substitute your own reader and collect the data strings in order, before any optional end-of-stream flush.

```rust
mod delta;
use goodput_client::stream::SseParser;

#[test]
fn split_reads() {
    for case in delta::delta_cases() {
        let mut reader = SseParser::new();
        let mut got = Vec::new();
        for bytes in case.reads {
            got.extend(reader.push(bytes));
        }
        assert_eq!(got, case.expected, "{}", case.plan);
    }
}
```

The six plans include both disconnects above, a split inside `ç`, an empty read between its two bytes, split CRLFs and one byte per read. Pass empty slices through as reads. Test your EOF policy separately. A reader can return the right event count with corrupted text, so compare the strings too.

### Interpret the report

Exit codes are `0` for success, `1` for a mismatch or adapter failure and `2` for usage, input or module-loading errors. Reports use zero-based `index` and `offset`. `value` means a string differs, `count` means event totals differ, `adapter-shape` means an invalid return type and `adapter-threw` covers exceptions or rejected promises. `--json` applies to completed checks. Usage errors go to stderr.

**Trust boundary.** A check imports and executes local code with the privileges of your Node process. Use trusted adapters and regular files only. The tool has no sandbox or execution timeout. Configure a CI timeout. Check reports omit event values, file paths and thrown messages. Adapter logs remain under your control. `emit` exports actual bytes, and base64 is reversible. Use synthetic inputs in shared outputs.

## What a pass covers

The [whole-buffer reference](src/reference.js) follows the dispatched-event rules in [WHATWG HTML §§9.2.5–6](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). It joins data lines, honors CR, LF and CRLF, strips one leading BOM and discards a pending event at EOF. It leaves JSON untouched. Event timing, reconnection, `retry`, network transport and tool execution are outside this comparison.

Two public reports describe [split UTF-8 and damaged tool output in jcode](https://github.com/1jehuang/jcode/issues/609) and [incomplete JSON in openai-go](https://github.com/openai/openai-go/issues/618). These motivated synthetic cases. The suite makes no claim about the current state of either project. [eventsource-parser](https://github.com/rexxars/eventsource-parser) provides an incremental parser, while [StreamLens](https://github.com/alexandrmotologa/streamlens) inspects streams through a proxy. Use this harness to test your existing reader directly with controlled bytes.

[MIT license](LICENSE)
