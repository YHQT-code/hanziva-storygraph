#!/usr/bin/env node
import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectStory } from '../workbench/checker.mjs';
import { parseTwee, tweePassageName } from '../workbench/twee.mjs';

const MAX_STORY_BYTES = 1024 * 1024;
const help = `Check one local StoryGraph JSON or static Twine Twee story.

Usage: storygraph-check FILE
       storygraph-check --help

Input: .json, .twee, or .tw (UTF-8, up to 1 MiB).
Output: JSON with valid and diagnostics.
Exit status: 0 valid, 1 story or format errors, 2 usage or input read errors.
`;

async function readStory(file) {
  try {
    if (!(await stat(file)).isFile()) throw new Error('Expected a regular file.');
    const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);
    const handle = await open(file, flags);
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error('Expected a regular file.');
      if (info.size > MAX_STORY_BYTES) throw new Error('Choose a story up to 1 MiB.');

      const chunks = [];
      for await (const chunk of handle.createReadStream({ start: 0, end: MAX_STORY_BYTES, autoClose: false })) {
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (bytes.length > MAX_STORY_BYTES) throw new Error('Choose a story up to 1 MiB.');
      return bytes;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error.code) throw new Error('Could not read the story as a regular file.');
    throw error;
  }
}

function formatDiagnostic(message) {
  return { valid: false, diagnostics: [{ code: 'format', message, scene: null, choice: null, target: null }] };
}

function inspect(bytes, extension) {
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return formatDiagnostic('The story must be valid UTF-8 text.');
  }
  if (extension === '.json') {
    const { valid, diagnostics } = inspectStory(source);
    return { valid, diagnostics };
  }

  let story;
  try {
    story = parseTwee(source);
  } catch (error) {
    return formatDiagnostic(error.message);
  }
  const { valid, diagnostics } = inspectStory(JSON.stringify(story));
  return {
    valid,
    diagnostics: diagnostics.map((issue) => issue.code === 'format' ? issue : ({
      ...issue,
      message: issue.message.replace(/'([^']+)'/g, (_, id) => JSON.stringify(tweePassageName(id))),
      scene: tweePassageName(issue.scene),
      target: tweePassageName(issue.target),
    })),
  };
}

async function main(args) {
  let file;
  let extension;
  let bytes;
  try {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { help: { type: 'boolean', short: 'h' } } });
    if (values.help) {
      process.stdout.write(help);
      return 0;
    }
    if (positionals.length !== 1 || !positionals[0]) throw new Error('Provide one local story file.');
    [file] = positionals;
    extension = extname(file).toLowerCase();
    if (!['.json', '.twee', '.tw'].includes(extension)) throw new Error('Use a .json, .twee, or .tw story file.');
    bytes = await readStory(file);
  } catch (error) {
    const message = error.message.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) =>
      '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
    process.stderr.write(`storygraph-check: ${message}\nUse --help for usage.\n`);
    return 2;
  }

  const report = inspect(bytes, extension);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.valid ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
