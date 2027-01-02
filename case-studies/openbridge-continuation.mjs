import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkContinuation } from './continuation.mjs';

const usage = 'node case-studies/openbridge-continuation.mjs <trusted OpenBridge checkout> [--chat] [--all-cuts]';
const [root, ...options] = process.argv.slice(2);
const flags = new Set(options);
if (root === '--help') {
  console.log(usage);
} else if (!root || root.startsWith('-') || flags.size !== options.length ||
    options.some(flag => flag !== '--chat' && flag !== '--all-cuts')) {
  console.error(usage);
  process.exitCode = 2;
} else {
  const path = pathToFileURL(resolve(root, 'src/protocols/index.js'));
  const bridge = await import(path).catch(() => null);
  if (typeof bridge?.dispatchUniversalRequest !== 'function') {
    console.error('Cannot load the OpenBridge dispatcher');
    process.exitCode = 2;
  } else {
    try {
      const compat = flags.has('--chat') ? 'openai-chat' : 'gemini';
      console.log('PASS', await checkContinuation(bridge.dispatchUniversalRequest, flags.has('--all-cuts'), compat));
    } catch (err) {
      console.error('FAIL', err.message);
      process.exitCode = 1;
    }
  }
}
