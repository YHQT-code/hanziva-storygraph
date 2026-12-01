import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('./check.mjs', import.meta.url));
const json = fileURLToPath(new URL('../src/storygraph/data/example.json', import.meta.url));
const twee = fileURLToPath(new URL('../workbench/example.twee', import.meta.url));
const trap = fileURLToPath(new URL('../guides/waiting-room.twee', import.meta.url));

function run(...args) {
  const result = spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', timeout: 5_000 });
  assert.ifError(result.error);
  return result;
}

test('checks JSON and Twee and reports original passage names for trapped branches', () => {
  for (const source of [json, twee]) {
    const result = run(source);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), { valid: true, diagnostics: [] });
  }
  const result = run(trap);
  assert.equal(result.status, 1);
  const { valid, diagnostics } = JSON.parse(result.stdout);
  assert.equal(valid, false);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].code, 'no-ending');
  assert.equal(diagnostics[0].scene, 'Waiting room');
  assert.match(diagnostics[0].message, /Waiting room/);
});

test('separates story-format diagnostics from usage and read failures', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'storygraph-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const malformed = join(root, 'example.TW');
  const invalidUtf8 = join(root, 'encoding.json');
  const oversized = join(root, 'oversized.json');
  await Promise.all([
    writeFile(malformed, ':: Start\n<<set $flag to true>>\n'),
    writeFile(invalidUtf8, Buffer.from([0xff])),
    writeFile(oversized, '').then(() => truncate(oversized, 1024 * 1024 + 1)),
  ]);
  for (const [file, message] of [[malformed, /Twee line 2/], [invalidUtf8, /UTF-8/]]) {
    const result = run(file);
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ code }) => code), ['format']);
    assert.match(JSON.parse(result.stdout).diagnostics[0].message, message);
  }
  for (const [args, message] of [
    [[], /Provide one local story file/],
    [[json, twee], /Provide one local story file/],
    [[join(root, 'story.txt')], /Use a .json, .twee, or .tw/],
    [[join(root, 'missing.json')], /Could not read the story/],
    [[oversized], /up to 1 MiB/],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
  }
  assert.equal(run('--help').status, 0);
});
