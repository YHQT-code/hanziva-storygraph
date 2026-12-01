import { createRouteLookup } from './replay.mjs';

const detailLimit = 60;
const sceneNameLimit = 140;
const issueTypes = new Map([
  ['broken-target', ['Broken choice', 'Broken choices']],
  ['duplicate-scene', ['Repeated scene ID', 'Repeated scene IDs']],
  ['missing-start', ['Missing start scene', 'Missing start scenes']],
  ['unreachable', ['Unreachable scene', 'Unreachable scenes']],
  ['no-ending', ['Branch without an ending', 'Branches without an ending']],
  ['format', ['Story format', 'Story format issues']],
]);
const otherIssue = ['Other issue', 'Other issues'];

const reviewStyle = `
:root { color-scheme: light; font: 1rem/1.55 system-ui, sans-serif; background: #f6f2e8; color: #1e2b22; }
* { box-sizing: border-box; }
body { margin: 0; padding: clamp(1rem, 5vw, 3.5rem); }
main, footer { max-width: 47rem; margin-inline: auto; }
header { margin-block: 0.5rem 1.6rem; }
h1 { margin: 0; font: 500 clamp(2.15rem, 7vw, 4rem)/1.06 Georgia, serif; letter-spacing: -0.045em; }
h2 { margin: 0 0 0.75rem; font-size: 1.18rem; }
h3 { margin: 0; font-size: 1rem; }
p { margin: 0.65rem 0 0; }
section { padding: clamp(0.9rem, 4vw, 1.5rem); margin-block: 0.85rem; background: #fffdf7; border: 1px solid #c8cdbe; border-radius: 0.7rem; }
.status { color: #8e3a28; font-weight: 700; }
.status.pass { color: #18543b; }
.muted, footer { color: #4d5c50; }
.metrics, .totals, .context { margin: 0; }
.metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; }
.metrics > div { padding: 0.55rem 0.65rem; background: #e8efe4; border-radius: 0.35rem; }
.metrics dd { font-size: 1.2rem; font-weight: 730; }
dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.totals > div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.45rem 0; border-block-end: 1px solid #dde1d5; }
.totals dd { font-weight: 700; }
.diagnostics { list-style: none; padding: 0; margin: 0.65rem 0 0; }
.diagnostic { border-block-start: 1px solid #dde1d5; padding: 0.8rem 0; }
.diagnostic:last-child { padding-block-end: 0; }
.context { display: flex; flex-wrap: wrap; gap: 0.45rem 1.25rem; margin-block: 0.3rem; }
.context > div { max-width: 100%; }
.context dt { font-size: 0.88rem; color: #4d5c50; }
.route { margin-block-start: 0.6rem; }
.route summary { min-height: 2.65rem; padding-block: 0.45rem; color: #18543b; font-weight: 690; cursor: pointer; }
.route ol { margin: 0.2rem 0; padding-inline-start: 1.65rem; }
.route li { padding-block: 0.17rem; overflow-wrap: anywhere; }
bdi { overflow-wrap: anywhere; }
footer { margin-block: 1.3rem 0; font-size: 0.92rem; }
a { color: #18543b; text-underline-offset: 0.2em; }
:focus-visible { outline: 3px solid #18543b; outline-offset: 3px; }
@media (min-width: 36rem) { .metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
`;

// SHA-256 of the exact style block, including its leading and trailing newlines.
const styleHash = 'X6h1iKsXRN8qiroLZn+Jcc8hcxG6jwipm8ukWZ2QMsw=';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function displayName(name) {
  const preview = [];
  for (const point of name) {
    if (preview.length === sceneNameLimit) {
      return { text: preview.slice(0, -1).join('') + '…', shortened: true };
    }
    preview.push(point);
  }
  return { text: name, shortened: false };
}

function labelCount(label, count) {
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(count)}</dd></div>`;
}

function issueCounts(diagnostics) {
  const counts = new Map();
  for (const { code } of diagnostics) {
    const type = issueTypes.get(code) ?? otherIssue;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...issueTypes.values(), otherIssue]
    .filter((type) => counts.has(type))
    .map((type) => labelCount(counts.get(type) === 1 ? type[0] : type[1], counts.get(type)))
    .join('');
}

function routeHtml(issue, routeTo, scene) {
  if (issue.code === 'unreachable') return '<p class="muted">No route from the start.</p>';
  if (issue.code !== 'broken-target' && issue.code !== 'no-ending') return '';
  const route = routeTo(issue.scene);
  if (!route) return '<p class="muted">No route from the start.</p>';
  if (!route.totalSteps) return '<p class="muted">The issue is at the start scene.</p>';

  const label = route.totalSteps === 1 ? 'choice' : 'choices';
  const rows = route.steps.map(({ from, choice, to }) =>
    `<li>Choice ${escapeHtml(choice)} at ${scene(from)} → ${scene(to)}</li>`).join('');
  const limitNote = route.truncated
    ? `<p class="muted">Showing the first ${escapeHtml(route.steps.length)} of ${escapeHtml(route.totalSteps)} choices.</p>`
    : '';
  return `<details class="route"><summary>Shortest route · ${escapeHtml(route.totalSteps)} ${label}</summary><ol>${rows}</ol>${limitNote}</details>`;
}

function diagnosticHtml(issue, routeTo, scene) {
  const { code, choice } = issue;
  const [label] = issueTypes.get(code) ?? otherIssue;
  let context = '';
  if (code !== 'format' && issueTypes.has(code)) {
    if (typeof issue.scene === 'string') context += `<div><dt>Scene</dt><dd>${scene(issue.scene)}</dd></div>`;
    if (Number.isSafeInteger(choice) && choice > 0) context += labelCount('Choice', choice);
    if (typeof issue.target === 'string' && (code === 'broken-target' || code === 'missing-start')) {
      context += `<div><dt>${code === 'missing-start' ? 'Start scene' : 'Missing target'}</dt><dd>${scene(issue.target)}</dd></div>`;
    }
  }
  const contextHtml = context ? `<dl class="context">${context}</dl>` : '';
  return `<li class="diagnostic"><h3>${escapeHtml(label)}</h3>${contextHtml}${routeTo ? routeHtml(issue, routeTo, scene) : ''}</li>`;
}

function detailsHtml(story, diagnostics, sceneName) {
  if (!diagnostics.length) return '';
  const missingStart = diagnostics.some(({ code }) => code === 'missing-start');
  const repeatedIds = diagnostics.some(({ code }) => code === 'duplicate-scene');
  const routeTo = story && !missingStart && !repeatedIds ? createRouteLookup(story) : null;
  let hasShortenedNames = false;
  const sceneLabels = new Map();
  const scene = (id) => {
    if (!sceneLabels.has(id)) {
      const label = sceneName(id);
      const { text, shortened } = displayName(typeof label === 'string' && label ? label : id);
      hasShortenedNames ||= shortened;
      sceneLabels.set(id, `<bdi dir="auto">${escapeHtml(text)}</bdi>`);
    }
    return sceneLabels.get(id);
  };

  const entries = diagnostics.slice(0, detailLimit).map((issue) => diagnosticHtml(issue, routeTo, scene)).join('');
  const countNote = diagnostics.length > detailLimit
    ? `<p class="muted">Showing ${detailLimit} of ${escapeHtml(diagnostics.length)} issues.</p>`
    : '';
  const shorteningNote = hasShortenedNames ? '<p class="muted">Long scene names are shortened in this report.</p>' : '';
  const startNote = missingStart ? '<p class="muted">Routes are unavailable because the start scene is missing.</p>' : '';
  const repeatNote = repeatedIds ? '<p class="muted">Routes are unavailable because scene IDs are repeated.</p>' : '';
  return `<section aria-labelledby="details-heading"><h2 id="details-heading">Diagnostic details</h2>${countNote}${shorteningNote}${startNote}${repeatNote}<ul class="diagnostics">${entries}</ul></section>`;
}

export function buildReviewHtml({ story, valid, diagnostics }, { includeSteps = false, sceneName = (id) => id } = {}) {
  const issueCount = diagnostics.length;
  const status = valid ? 'Check passed' : `${issueCount} ${issueCount === 1 ? 'issue' : 'issues'} found`;
  const counts = issueCounts(diagnostics);
  const sceneCounts = story ? [
    labelCount('Scenes', story.scenes.length),
    labelCount('Choices', story.scenes.reduce((total, scene) => total + scene.choices.length, 0)),
    labelCount('Endings', story.scenes.filter((scene) => scene.ending).length),
  ].join('') : '';
  const details = includeSteps ? detailsHtml(story, diagnostics, sceneName) : '';
  const scope = includeSteps
    ? 'Includes issue counts and available scene details and route previews.'
    : 'Includes check status and issue counts.';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'none'; style-src 'sha256-${styleHash}'; base-uri 'none'; form-action 'none'">
  <title>StoryGraph review</title>
  <style>${reviewStyle}</style>
</head>
<body>
  <main>
    <header>
      <h1>StoryGraph review</h1>
      <p class="muted">${scope}</p>
    </header>
    <section aria-labelledby="summary-heading">
      <h2 id="summary-heading">Summary</h2>
      <p class="status${valid ? ' pass' : ''}">${escapeHtml(status)}</p>
      <dl class="metrics">${labelCount('Issues', issueCount)}${sceneCounts}</dl>
    </section>
    <section aria-labelledby="types-heading">
      <h2 id="types-heading">Issues by type</h2>
      ${counts ? `<dl class="totals">${counts}</dl>` : '<p>No issues found.</p>'}
    </section>
    ${details}
  </main>
  <footer><a href="https://yhqt-code.github.io/hanziva-storygraph/workbench/" rel="noreferrer">Open the StoryGraph workbench</a></footer>
</body>
</html>
`;
}
