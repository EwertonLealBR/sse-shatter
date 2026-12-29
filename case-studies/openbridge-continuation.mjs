import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkContinuation } from './continuation.mjs';

const usage = 'node case-studies/openbridge-continuation.mjs <trusted OpenBridge checkout> [--all-cuts]';
const [root, option, ...extra] = process.argv.slice(2);
if (root === '--help') {
  console.log(usage);
} else if (!root || root.startsWith('-') || (option !== undefined && option !== '--all-cuts') || extra.length) {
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
      console.log('PASS', await checkContinuation(bridge.dispatchUniversalRequest, Boolean(option)));
    } catch (err) {
      console.error('FAIL', err.message);
      process.exitCode = 1;
    }
  }
}
