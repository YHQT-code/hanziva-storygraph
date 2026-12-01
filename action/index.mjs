import { constants } from 'node:fs';
import { appendFile, lstat, open, realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep, win32 } from 'node:path';
import { inspectStory } from '../workbench/checker.mjs';
import { parseTwee, tweePassageName } from '../workbench/twee.mjs';

const MAX_STORY_BYTES = 1024 * 1024;
const MAX_ANNOTATIONS = 20;

function withinWorkspace(root, file) {
  const name = relative(root, file);
  if (!name || isAbsolute(name) || name === '..' || name.startsWith(`..${sep}`)) {
    throw new Error('The story must be a file inside GITHUB_WORKSPACE.');
  }
  return name.split(sep).join('/');
}

async function loadStory(workspace, requested) {
  if (!workspace || !isAbsolute(workspace)) {
    throw new Error('GITHUB_WORKSPACE must be an absolute directory path.');
  }
  if (!requested?.trim() || isAbsolute(requested) || win32.parse(requested).root || /\p{Cc}/u.test(requested)) {
    throw new Error('Set the story input to a relative path inside GITHUB_WORKSPACE.');
  }
  const extension = extname(requested).toLowerCase();
  if (!['.json', '.twee', '.tw'].includes(extension)) {
    throw new Error('The story input must end in .json, .twee, or .tw.');
  }

  const root = await realpath(workspace).catch(() => {
    throw new Error('Could not locate GITHUB_WORKSPACE.');
  });
  const candidate = resolve(root, requested);
  withinWorkspace(root, candidate);
  const resolved = await realpath(candidate).catch(() => {
    throw new Error('Could not locate the story file. Check the path and checkout step.');
  });
  const file = withinWorkspace(root, resolved);

  let bytes;
  try {
    if (!(await lstat(resolved)).isFile()) throw new Error();
    // Avoid following a replaced final symlink or blocking on a replaced FIFO on systems with these flags.
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
    const handle = await open(resolved, flags);
    try {
      if (!(await handle.stat()).isFile()) throw new Error();
      const chunks = [];
      for await (const chunk of handle.createReadStream({ start: 0, end: MAX_STORY_BYTES, autoClose: false })) {
        chunks.push(chunk);
      }
      bytes = Buffer.concat(chunks);
    } finally {
      await handle.close();
    }
  } catch {
    throw new Error('Could not open the story as a readable regular file.');
  }
  if (bytes.length > MAX_STORY_BYTES) throw new Error('Choose a story up to 1 MiB.');
  return { file, extension, source: bytes.toString('utf8') };
}

function inspect({ source, extension }) {
  if (extension === '.json') return inspectStory(source);
  let parsed;
  try {
    parsed = parseTwee(source);
  } catch (error) {
    return { valid: false, diagnostics: [{ code: 'format', message: error.message }] };
  }
  const result = inspectStory(JSON.stringify(parsed));
  const diagnostics = result.diagnostics.map((issue) => ({
    ...issue,
    message: issue.code === 'format' ? issue.message : issue.message.replace(/'([^']+)'/g,
      (_, id) => JSON.stringify(tweePassageName(id))),
  }));
  return { valid: result.valid, diagnostics };
}

function escapeData(value) {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function emitError({ code, message }, file) {
  const fields = [`title=StoryGraph ${code}`];
  if (file) fields.push(`file=${escapeData(file).replaceAll(':', '%3A').replaceAll(',', '%2C')}`);
  console.log(`::error ${fields.join(',')}::${escapeData(message)}`);
}

let file;
let result;
try {
  const story = await loadStory(process.env.GITHUB_WORKSPACE, process.env.INPUT_STORY);
  file = story.file;
  result = inspect(story);
} catch (error) {
  result = { valid: false, diagnostics: [{ code: 'input', message: error.message }] };
}

const { valid, diagnostics } = result;
for (const diagnostic of diagnostics.slice(0, MAX_ANNOTATIONS)) emitError(diagnostic, file);
if (diagnostics.length > MAX_ANNOTATIONS) {
  console.log(`Showing the first ${MAX_ANNOTATIONS} of ${diagnostics.length} StoryGraph diagnostics.`);
}
if (valid) console.log('StoryGraph check passed.');
else process.exitCode = 1;

if (process.env.GITHUB_OUTPUT) {
  try {
    await appendFile(process.env.GITHUB_OUTPUT, `valid=${valid}\ndiagnostics-count=${diagnostics.length}\n`);
  } catch {
    emitError({ code: 'output', message: 'Could not write StoryGraph step outputs.' });
    process.exitCode = 1;
  }
}
