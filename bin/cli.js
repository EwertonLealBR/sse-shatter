#!/usr/bin/env node
import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { check, fixture, fixtures, replay } from '../index.js';
import { MAX_BYTES } from '../src/reference.js';
import { MAX_PAIR_BYTES } from '../src/replay.js';

const help = [
  'sse-shatter check <trusted-adapter.mjs> [options]',
  'sse-shatter emit --case <plan> [--fixture <name> | --file <path>]',
  '',
  'Input: --fixture ' + fixtures.join('|') + ' (default delta) or --file <path>',
  'Plans: --case whole|byte|utf8|crlf|split:N|pair:A,B|prefix:N|prefix:N@split:K|seed:N',
  '  pair:A,B makes three reads, including empty reads (0 <= A <= B <= input length).',
  '  prefix:N@split:K reads K bytes, then N-K bytes, then EOF (0 < K < N < input length).',
  'Check: --seed N --trials N --all-cuts --events --isolate --json',
  '  --all-pairs replaces other generators. Try every ordered pair up to ' + MAX_PAIR_BYTES + ' input bytes.',
  '',
  'check runs your local adapter with full Node.js privileges.',
  'emit writes the actual stream bytes as base64 to stdout.',
  'Exit codes: 0 success, 1 check failed, 2 usage or input error.',
].join('\n');

async function readInput(path) {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error();
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_BYTES) throw new Error();
    return bytes.subarray(0, length);
  } finally {
    await handle.close();
  }
}

function number(text) {
  if (text === undefined) return;
  if (!/^(0|[1-9]\d{0,9})$/.test(text)) throw new Error();
  return Number(text);
}

function reject(message) {
  console.error('sse-shatter: ' + message);
  return 2;
}

async function main() {
  const { values, positionals, tokens } = parseArgs({
    allowPositionals: true,
    tokens: true,
    options: {
      fixture: { type: 'string' },
      file: { type: 'string' },
      case: { type: 'string' },
      seed: { type: 'string' },
      trials: { type: 'string' },
      'all-cuts': { type: 'boolean' },
      'all-pairs': { type: 'boolean' },
      events: { type: 'boolean' },
      isolate: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(help);
    return 0;
  }
  const [command, path] = positionals;
  const options = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(options).size !== options.length) return reject('Duplicate option');
  if (values.file !== undefined && values.fixture !== undefined) {
    return reject('Choose a fixture or a file');
  }
  if (command === 'emit') {
    if (positionals.length !== 1 || !values.case ||
        options.some(name => !['file', 'case', 'fixture'].includes(name))) {
      return reject('emit needs one --case and optional input');
    }
  } else if (command !== 'check' || positionals.length !== 2 || !path) {
    return reject('Expected check <trusted-adapter.mjs> or emit --case <plan>. See --help');
  }

  let input;
  try {
    input = values.file === undefined ? fixture(values.fixture) : await readInput(values.file);
  } catch {
    return reject('Unknown fixture or unreadable input. Use a regular file up to 65536 bytes');
  }
  if (command === 'emit') {
    const chunks = replay(input, values.case).map(bytes => Buffer.from(bytes).toString('base64'));
    console.log(JSON.stringify({ case: values.case, chunks }));
    return 0;
  }

  const config = { events: values.events ?? false, isolate: values.isolate ?? false };
  if (values['all-pairs']) {
    if (options.some(name => ['case', 'all-cuts', 'seed', 'trials'].includes(name))) {
      return reject('Use --all-pairs without another plan or generator');
    }
    if (Buffer.byteLength(input) > MAX_PAIR_BYTES) {
      return reject('--all-pairs requires at most ' + MAX_PAIR_BYTES + ' bytes');
    }
    config.allPairs = true;
  } else if (values.case !== undefined) {
    if (values['all-cuts'] || values.seed !== undefined || values.trials !== undefined) {
      return reject('Use --case alone or choose a generator');
    }
    replay(input, values.case);
    config.only = values.case;
  } else {
    config.seed = number(values.seed) ?? 42;
    config.trials = number(values.trials) ?? 8;
    config.allCuts = Boolean(values['all-cuts']);
    if (config.trials > 256 || config.seed > 0xffffffff) {
      return reject('Use 0–256 trials and a 32-bit unsigned seed');
    }
    if (config.allCuts && Buffer.byteLength(input) > 2048) {
      return reject('--all-cuts requires at most 2048 bytes');
    }
  }
  let parser;
  try {
    parser = (await import(pathToFileURL(resolve(path)).href)).default;
    if (typeof parser !== 'function') throw new Error();
  } catch {
    return reject('Cannot load local adapter with a default function export');
  }

  const result = await check(parser, input, config);
  if (values.json) {
    console.log(JSON.stringify(result));
  } else if (result.ok) {
    console.log('PASS ' + result.checked + (result.checked === 1 ? ' case' : ' cases'));
  } else {
    console.log('FAIL ' + JSON.stringify(result));
    const plan = result.isolation?.match ?? result.case;
    console.log('Replay with the same input and adapter. Replace generator flags with --case ' + plan);
  }
  return result.ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch {
  process.exitCode = reject('Invalid option, number or case. See --help');
}
