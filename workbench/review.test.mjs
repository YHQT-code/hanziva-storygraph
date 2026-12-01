import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createRouteLookup } from './replay.mjs';
import { buildReviewHtml } from './review.mjs';

const privateTitle = 'UNDISCLOSED_STORY_TITLE';
const privateProse = 'UNDISCLOSED_NARRATIVE';
const privateChoice = 'UNDISCLOSED_CHOICE_TEXT';
const privateMessage = 'UNDISCLOSED_DIAGNOSTIC_MESSAGE';
const id = (slug) => `private-scene-${slug}`;

function scene(name, targets = []) {
  return {
    id: id(name),
    text: privateProse,
    ending: targets.length === 0,
    choices: targets.map((target) => ({ text: privateChoice, target: id(target) })),
  };
}

function issue(code, name = null, choice = null, target = null) {
  return {
    code, message: privateMessage, scene: name === null ? null : id(name),
    choice, target: target === null ? null : id(target),
  };
}

function sampleResult() {
  return {
    valid: false,
    story: {
      title: privateTitle,
      start: id('start'),
      scenes: [
        scene('start', ['longer', 'fork', 'equal', 'absent-neighbor', 'loop']),
        scene('longer', ['long-middle']), scene('long-middle', ['handoff']),
        scene('equal', ['handoff']), scene('fork', ['absent-at-fork', 'handoff']),
        scene('handoff', ['ending', 'missing-destination']), scene('ending'),
        scene('isolated'), scene('loop', ['loop']),
      ],
    },
    diagnostics: [
      issue('broken-target', 'handoff', 2, 'missing-destination'),
      issue('unreachable', 'isolated'),
      issue('no-ending', 'loop'),
    ],
  };
}

function textOf(markup) {
  const characters = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return markup.replace(/<style>[\s\S]*?<\/style>/gu, '')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);/giu, (_, key) => {
      if (key.startsWith('#x')) return String.fromCodePoint(Number.parseInt(key.slice(2), 16));
      if (key.startsWith('#')) return String.fromCodePoint(Number(key.slice(1)));
      return characters[key];
    })
    .replace(/\s+/gu, ' ')
    .trim();
}

function routesIn(html) {
  return [...html.matchAll(/<details class="route">([\s\S]*?)<\/details>/gu)].map(([, contents]) => textOf(contents));
}

test('default review contains aggregate counts without identifiers, prose, choices, or raw diagnostics', () => {
  const html = buildReviewHtml(sampleResult());
  const visible = textOf(html);
  assert.match(visible, /StoryGraph review/u);
  assert.match(visible, /Issues by type/u);
  assert.match(visible, /Issues 3/u);
  assert.match(visible, /Scenes 9/u);
  assert.match(visible, /Choices 13/u);
  assert.match(visible, /Endings 2/u);
  assert.match(visible, /Broken choice\S* 1/u);
  assert.match(visible, /Unreachable scene\S* 1/u);
  assert.doesNotMatch(html, /UNDISCLOSED_|private-scene-|<li class="diagnostic">|<details class="route">/u);
});

test('review treats parser messages as private even when diagnostic details are enabled', () => {
  const result = { story: null, valid: false, diagnostics: [issue('format')] };
  for (const includeSteps of [false, true]) {
    const html = buildReviewHtml(result, { includeSteps });
    assert.match(textOf(html), /Story format/u);
    assert.doesNotMatch(html, /UNDISCLOSED_DIAGNOSTIC_MESSAGE/u);
    assert.deepEqual(routesIn(html), []);
  }
});

test('replay follows the first shortest valid route and keeps original choice numbers', () => {
  const find = createRouteLookup(sampleResult().story);
  assert.deepEqual(find(id('handoff')), {
    steps: [
      { from: id('start'), choice: 2, to: id('fork') },
      { from: id('fork'), choice: 2, to: id('handoff') },
    ],
    totalSteps: 2,
    truncated: false,
  });
  assert.deepEqual(find(id('start')), { steps: [], totalSteps: 0, truncated: false });
  assert.equal(find(id('isolated')), null);
  assert.equal(find(id('absent-neighbor')), null);
});

test('opt-in review shows numbered steps and a broken target without exposing the story text', () => {
  const html = buildReviewHtml(sampleResult(), { includeSteps: true });
  const visible = textOf(html);
  assert.match(visible, /Diagnostic details/u);
  assert.match(visible, /Scene private-scene-handoff Choice 2 Missing target private-scene-missing-destination/u);
  const [broken, loop] = routesIn(html);
  assert.match(broken, /Shortest route · 2 choices/u);
  assert.match(broken, /Choice 2 at private-scene-start → private-scene-fork/u);
  assert.match(broken, /Choice 2 at private-scene-fork → private-scene-handoff/u);
  assert.doesNotMatch(broken, /private-scene-(?:longer|equal|absent)/u);
  assert.match(loop, /Shortest route · 1 choice/u);
  assert.match(visible, /Unreachable scene Scene private-scene-isolated No route from the start\./u);
  assert.doesNotMatch(html, /UNDISCLOSED_/u);
});

test('ambiguous or missing starts cannot produce a replay route', () => {
  const result = sampleResult();
  const duplicate = {
    ...result,
    story: { ...result.story, scenes: [...result.story.scenes, scene('fork', ['handoff'])] },
    diagnostics: [issue('duplicate-scene', 'fork'), ...result.diagnostics],
  };
  const missing = {
    ...result,
    story: { ...result.story, start: id('absent-start') },
    diagnostics: [issue('missing-start', null, null, 'absent-start'), ...result.diagnostics],
  };
  assert.equal(createRouteLookup(null)(id('handoff')), null);
  for (const [invalid, explanation] of [
    [duplicate, /Routes are unavailable because scene IDs are repeated\./u],
    [missing, /Routes are unavailable because the start scene is missing\./u],
  ]) {
    assert.equal(createRouteLookup(invalid.story)(id('handoff')), null);
    const html = buildReviewHtml(invalid, { includeSteps: true });
    assert.match(textOf(html), explanation);
    assert.deepEqual(routesIn(html), []);
  }
});

test('review bounds diagnostic details and replays while preserving the total counts', () => {
  const name = (number) => `chain-${String(number).padStart(2, '0')}`;
  const story = {
    title: privateTitle,
    start: id(name(0)),
    scenes: Array.from({ length: 31 }, (_, index) => scene(name(index), index < 30 ? [name(index + 1)] : ['missing-00'])),
  };
  const route = createRouteLookup(story)(id(name(30)));
  assert.equal(route.totalSteps, 30);
  assert.equal(route.steps.length, 24);
  assert.equal(route.steps[0].from, id(name(0)));
  assert.equal(route.steps.at(-1).to, id(name(24)));
  assert.equal(route.truncated, true);

  const diagnostics = Array.from({ length: 67 }, (_, index) => issue(
    'broken-target', index === 0 ? name(30) : name(0), 1,
    `missing-${String(index).padStart(2, '0')}`,
  ));
  const html = buildReviewHtml({ story, valid: false, diagnostics }, { includeSteps: true });
  assert.equal([...html.matchAll(/<li class="diagnostic">/gu)].length, 60);
  const visible = textOf(html);
  assert.match(visible, /Showing 60 of 67 issues\./u);
  assert.match(visible, /private-scene-missing-59/u);
  assert.doesNotMatch(visible, /private-scene-missing-60/u);
  const [details] = routesIn(html);
  assert.match(details, /Shortest route · 30 choices/u);
  assert.match(details, /Showing the first 24 of 30 choices\./u);
  assert.match(details, /private-scene-chain-24/u);
  assert.doesNotMatch(details, /private-scene-chain-25/u);
});

test('review escapes displayed names and contains only hash-authorized styles and navigation', () => {
  const unsafe = '<img src="https://invalid.example/" onerror="alert(1)"> & \'quote\'';
  const html = buildReviewHtml(sampleResult(), {
    includeSteps: true,
    sceneName: (sceneId) => sceneId === id('handoff') ? unsafe : sceneId,
  });
  assert.ok(textOf(html).includes(unsafe));
  assert.ok(!html.includes(unsafe));
  assert.doesNotMatch(html, /<(?:script|img|iframe|object|embed|link|form)\b/iu);
  assert.doesNotMatch(html, /<[^>]+\b(?:src|srcset|ping|on\w+)=/iu);
  const [, policy] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/u);
  const [, style] = html.match(/<style>([\s\S]*?)<\/style>/u);
  const digest = createHash('sha256').update(style).digest('base64');
  const directives = policy.split(';').map((directive) => directive.trim());
  assert.ok(directives.includes("default-src 'none'"));
  assert.ok(directives.includes("connect-src 'none'"));
  assert.ok(directives.includes(`style-src 'sha256-${digest}'`));
  assert.ok(!directives.some((directive) => directive.startsWith('script-src ') && directive !== "script-src 'none'"));
  assert.doesNotMatch(style, /@import\b|\burl\s*\(/iu);
  assert.deepEqual([...html.matchAll(/\bhref="([^"]+)"/gu)].map(([, href]) => href), [
    'https://yhqt-code.github.io/hanziva-storygraph/workbench/',
  ]);
});
