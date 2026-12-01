import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inspectStory } from './checker.mjs';

const fixture = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const pythonSource = fileURLToPath(new URL('../src', import.meta.url));

test('the browser and Python CLI agree on v1 graph and format diagnostics', () => {
  const directory = mkdtempSync(join(tmpdir(), 'storygraph-parity-'));
  const filename = join(directory, 'story.json');
  const valid = fixture('../src/storygraph/data/example.json');
  const broken = fixture('./broken.json');
  const invalidStructure = JSON.parse(broken);
  invalidStructure.start = 'missing';
  invalidStructure.scenes.push(invalidStructure.scenes[0]);
  const cases = [
    valid,
    broken,
    JSON.stringify(invalidStructure),
    valid.replace('"version": 1', '"version": 1.0'),
    valid.replace('"version": 1', '"version": 1, "vers\\u0069on": 1'),
    valid.replace('"id": "arrival"', '"id": "arrival\\n"'),
  ];

  try {
    for (const source of cases) {
      writeFileSync(filename, source);
      const cli = spawnSync('python3', ['-m', 'storygraph', 'check', filename, '--json'], {
        encoding: 'utf8',
        env: { ...process.env, PYTHONPATH: pythonSource },
      });
      assert.equal(cli.error, undefined);
      const expected = JSON.parse(cli.stdout);
      const actual = inspectStory(source);
      assert.equal(actual.valid, expected.valid);
      const compare = (issues) => issues.map(({ code, message, scene, choice, target }) => ({
        code,
        message: code === 'format' ? undefined : message,
        scene,
        choice,
        target,
      }));
      assert.deepEqual(compare(actual.diagnostics), compare(expected.diagnostics));
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});
