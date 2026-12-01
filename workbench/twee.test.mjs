import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectStory } from './checker.mjs';
import { parseTwee, tweePassageName } from './twee.mjs';

function inspect(source) {
  return inspectStory(JSON.stringify(parseTwee(source)));
}

test('imports Twee metadata and simple choices while keeping prose and destination names', () => {
  const source = [
    '\uFEFF:: StoryTitle',
    'The harbour 港',
    ':: StoryData',
    '{"format":"SugarCube","start":"Old road {north}"}',
    ':: Old road \\{north\\} [demo forest] {"position":"100,200"}',
    'We can [[check the lamp->Cabin 甲]] before dawn.',
    '\\:: A note on the door.',
    '',
    '[[Bridge<-Cross the bridge]]',
    '[[Open the gate|South Gate]] [[Harbor]]',
    ':: Cabin 甲',
    'You light the lamp.',
    ':: Bridge',
    'You cross the river.',
    ':: South Gate',
    'You find your bag.',
    ':: Harbor',
    'You meet the ferry.',
  ].join('\r\n');

  const story = parseTwee(source);
  assert.equal(story.title, 'The harbour 港');
  assert.equal(tweePassageName(story.start), 'Old road {north}');
  assert.equal(story.scenes[0].text, 'We can check the lamp before dawn.\n:: A note on the door.');
  assert.deepEqual(story.scenes[0].choices.map(({ text, target }) => [text, tweePassageName(target)]), [
    ['check the lamp', 'Cabin 甲'], ['Cross the bridge', 'Bridge'],
    ['Open the gate', 'South Gate'], ['Harbor', 'Harbor'],
  ]);
  assert.equal(story.scenes.filter((scene) => scene.ending).length, 4);
  assert.equal(inspect(source).valid, true);
});

test('keeps stable distinct IDs and uses Start and the passage name as safe defaults', () => {
  const source = ':: Start\n[[R]] [[twee-52]] [[终点 🌙]]\n:: R\n:: twee-52\n:: 终点 🌙\n';
  const first = parseTwee(source);
  assert.deepEqual(first, parseTwee(source));
  assert.equal(first.start, 'Start');
  assert.equal(first.scenes[0].text, 'Start');
  assert.equal(first.scenes[3].text, '终点 🌙');
  assert.equal(new Set(first.scenes.map((scene) => scene.id)).size, 4);
  assert.equal(tweePassageName(first.scenes[2].id), 'twee-52');
  assert.deepEqual(first.scenes[0].choices.map(({ target }) => target), first.scenes.slice(1).map(({ id }) => id));
  assert.equal(inspect(source).valid, true);
});

test('preserves duplicate passages and missing or case-mismatched targets for graph diagnostics', () => {
  const result = inspect(':: Start\n[[End room]]\n:: Start\nAgain.\n:: end room\nFinished.');
  assert.deepEqual(result.diagnostics.map((issue) => issue.code), ['duplicate-scene', 'broken-target']);
  assert.equal(tweePassageName(result.diagnostics[1].target), 'End room');
  assert.equal(inspect(':: Elsewhere\nFinished.').diagnostics[0].code, 'missing-start');
});

test('rejects malformed or unrepresentable Twee with actionable line errors', () => {
  const cases = [
    ['Intro\n:: Start\nText', /line 1: Expected a passage header/],
    [':: Start [tag\nText', /line 1: Expected a complete passage tag block/],
    [':: Start\\ \nText', /line 1: Passage names with leading or trailing whitespace/],
    [':: Start {"size":}\nText', /line 1: Passage metadata must be valid JSON/],
    [':: StoryData\n[]\n:: Start\nText', /line 1: StoryData must be a JSON object/],
    [':: StoryData\n{"format":"Chapbook"}\n:: Start\nText', /line 1: The static import supports/],
    [':: StoryData\n{"start":false}\n:: Start\nText', /line 1: StoryData.start/],
    [':: StoryTitle\nA\n:: StoryTitle\nB\n:: Start\nText', /line 3: StoryTitle appears more than once/],
    [':: Start [startup]\n(set: $n to 1)', /line 1: Passage .* uses unsupported Twine runtime behavior/],
    [':: StoryInit\n<<set $n to 1>>', /line 1: Passage .* uses unsupported Twine runtime behavior/],
    ...['<<goto "End">>', '(link-goto:"Go", "End")', 'Read $answer', '<a href="/">Back</a>',
      '/* [[Ignored]] */', '/% [[Ignored]] %/', '`[[Literal]]`', '"""[[Literal]]"""', '\\[[Escaped]]']
      .map((markup) => [`:: Start\n${markup}`, /line 2: .* outside the static subset/]),
    ...['[[link][set]]', '[[unfinished', '[conditional link]']
      .map((markup) => [`:: Start\n${markup}`, /line 2: Square brackets must form/]),
    [':: Start\n[[Continue->https://example.org]]', /line 2: .* external links cannot be imported/],
    [':: Start\n[[Continue|setup.next]]', /line 2: .* Expressions/],
    [':: Start\n[[First->Next|Not a second separator]]', /line 2: .* at most one arrow or pipe/],
    [':: Start\n[[Continue->]]', /line 2: .* needs a label and a target/],
  ];
  for (const [source, diagnostic] of cases) assert.throws(() => parseTwee(source), diagnostic, source);
});
