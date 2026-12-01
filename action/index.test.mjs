import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the action validates the checkout, emits outputs and escapes diagnostics', async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), 'storygraph-action-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const workspace = join(scratch, 'workspace');
  const stories = join(workspace, 'stories');
  await mkdir(stories, { recursive: true });
  const validStory = new URL('../src/storygraph/data/example.json', import.meta.url);
  await copyFile(validStory, join(stories, 'passing.json'));

  const original = await readFile(new URL('../guides/waiting-room.twee', import.meta.url), 'utf8');
  await writeFile(join(stories, 'chapter,100%.TW'), original.replaceAll('Waiting room', 'Waiting room %0A::warning::fake'));
  await writeFile(join(stories, 'invalid.twee'), ':: Start\n<<print 1>>\n');
  await copyFile(validStory, join(scratch, 'outside.json'));

  let attempt = 0;
  async function run(input) {
    const output = join(scratch, `output-${++attempt}`);
    const processResult = spawnSync(process.execPath, [fileURLToPath(new URL('index.mjs', import.meta.url))], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_WORKSPACE: workspace, INPUT_STORY: input, GITHUB_OUTPUT: output },
      timeout: 8000,
    });
    assert.ifError(processResult.error);
    assert.equal(processResult.stderr, '');
    return { ...processResult, outputs: await readFile(output, 'utf8') };
  }

  const pass = await run('stories/passing.json');
  assert.equal(pass.status, 0);
  assert.equal(pass.outputs, 'valid=true\ndiagnostics-count=0\n');

  const trap = await run('stories/chapter,100%.TW');
  assert.equal(trap.status, 1);
  assert.equal(trap.outputs, 'valid=false\ndiagnostics-count=1\n');
  assert.match(trap.stdout, /^::error title=StoryGraph no-ending,file=stories\/chapter%2C100%25\.TW::/);
  assert.match(trap.stdout, /Waiting room %250A::warning::fake/);
  assert.doesNotMatch(trap.stdout, /^::warning/m);

  const format = await run('stories/invalid.twee');
  assert.equal(format.status, 1);
  assert.match(format.stdout, /^::error title=StoryGraph format,file=stories\/invalid\.twee::Twee line 2:/);
  assert.equal(format.outputs, 'valid=false\ndiagnostics-count=1\n');

  const paths = ['../outside.json', 'C:\\outside.json', 'folder.json'];
  await mkdir(join(workspace, 'folder.json'));
  if (process.platform !== 'win32') {
    await symlink(join(scratch, 'outside.json'), join(workspace, 'outside-link.json'));
    paths.push('outside-link.json');
  }
  for (const path of paths) {
    const invalid = await run(path);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stdout, /^::error title=StoryGraph input::/);
    assert.equal(invalid.outputs, 'valid=false\ndiagnostics-count=1\n');
    assert.ok(!invalid.stdout.includes(scratch));
  }
});
