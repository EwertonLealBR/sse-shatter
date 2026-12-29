import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { reference } from 'sse-shatter';

const script = fileURLToPath(new URL('../examples/rust-replay.mjs', import.meta.url));

test('export Rust cases without replacing an existing file', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'rust replay '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  const file = join(cwd, 'delta cases.rs');
  assert.equal(run().status, 2);
  assert.equal(run(file, 'extra').status, 2);
  const first = run(file);
  assert.equal(first.status, 0, first.stderr);
  const text = readFileSync(file, 'utf8');
  assert.match(text, /"prefix:122@split:52", &\[52, 70\], 1/);
  assert.match(text, /"prefix:124@split:52", &\[52, 72\], 2/);
  assert.match(text, /"pair:52,52", &\[52, 0, \d+\], 3/);
  assert.match(text, /ação 🧩 读/);
  assert.equal(run(file).status, 1);
  assert.equal(readFileSync(file, 'utf8'), text);
});

test('Rust consumers see the same bytes as emit and the same data as reference', t => {
  const compiler = spawnSync('rustc', ['--version'], { encoding: 'utf8' });
  if (compiler.error?.code === 'ENOENT') return t.skip('optional Rust compiler unavailable');
  assert.equal(compiler.status, 0, compiler.stderr);
  const cwd = mkdtempSync(join(tmpdir(), 'rust reader '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [script, 'delta.rs'], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const probe = `
    include!("delta.rs");
    fn main() {
        for case in delta_cases() {
            println!("{}", case.plan);
            for read in case.reads { println!("r {:?}", read); }
            for data in case.expected { println!("d {:?}", data.as_bytes()); }
        }
    }
  `;
  writeFileSync(join(cwd, 'probe.rs'), probe);
  const build = spawnSync('rustc', ['--edition=2021', '-Dwarnings', 'probe.rs'], { cwd, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const exe = join(cwd, process.platform === 'win32' ? 'probe.exe' : 'probe');
  const out = spawnSync(exe, [], { cwd, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  const lines = out.stdout.trimEnd().split(/\r?\n/);
  const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
  for (const plan of ['prefix:122@split:52', 'prefix:124@split:52', 'split:52', 'pair:52,52', 'crlf', 'byte']) {
    assert.equal(lines.shift(), plan);
    const emit = spawnSync(process.execPath, [cli, 'emit', '--case', plan], { encoding: 'utf8' });
    assert.equal(emit.status, 0, emit.stderr);
    const chunks = JSON.parse(emit.stdout).chunks.map(c => Buffer.from(c, 'base64'));
    for (const bytes of chunks) assert.equal(lines.shift(), 'r [' + bytes.join(', ') + ']');
    for (const { data } of reference(Buffer.concat(chunks))) {
      assert.equal(lines.shift(), 'd [' + Buffer.from(data).join(', ') + ']');
    }
  }
  assert.deepEqual(lines, []);
});
