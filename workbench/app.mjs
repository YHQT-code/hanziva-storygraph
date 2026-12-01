import { inspectStory } from './checker.mjs';
import { buildPlayableHtml } from './export.mjs';
import { buildReviewHtml } from './review.mjs';
import { parseTwee, tweePassageName } from './twee.mjs';

const source = document.querySelector('#source');
const sourceLabel = document.querySelector('#source-label');
const sourceFormat = document.querySelector('#source-format');
const formatHelp = document.querySelector('#format-help');
const status = document.querySelector('#status');
const report = document.querySelector('#report');
const metrics = document.querySelector('#metrics');
const issues = document.querySelector('#issues');
const details = document.querySelector('#scene-details');
const sceneSummary = document.querySelector('#scene-summary');
const sceneList = document.querySelector('#scene-list');
const brokenButton = document.querySelector('#load-broken');
const cleanButton = document.querySelector('#load-clean');
const tweeButton = document.querySelector('#load-twee');
const sampleButtons = [brokenButton, cleanButton, tweeButton];
const download = document.querySelector('#download');
const downloadReview = document.querySelector('#download-review');
const includeReviewSteps = document.querySelector('#include-review-steps');
const exportPanel = document.querySelector('#playable-export');
const exportButton = document.querySelector('#export-html');
const checkButton = document.querySelector('#check');
const fileInput = document.querySelector('#story-file');
const dropZone = document.querySelector('#story-drop');
const importFeedback = document.querySelector('#import-feedback');
const maxBytes = 1024 * 1024;

const labels = {
  'broken-target': ['Broken choice', 'Point this choice to an existing scene, or add its missing destination.'],
  'duplicate-scene': ['Repeated scene ID', 'Give each scene a unique ID and update its incoming choices.'],
  'missing-start': ['Missing start scene', 'Set the story start to the ID of an existing scene.'],
  unreachable: ['Unreachable scene', 'Connect a choice on a reachable scene to this scene, or remove it.'],
  'no-ending': ['Branch without an ending', 'Add a route from this scene to an ending. Loops are allowed if they have an exit.'],
  format: ['Story format', 'Check the named field or syntax in the editor.'],
};

let requestNumber = 0;
let dragDepth = 0;
let latest;
let playableStory;
let scenes = new Map();
let sceneViews = new Map();
let selectedScene;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setStatus(message, tone = '') {
  status.textContent = message;
  status.dataset.tone = tone;
}

function clearReport(message, tone) {
  latest = undefined;
  playableStory = undefined;
  report.hidden = true;
  download.hidden = true;
  downloadReview.disabled = true;
  includeReviewSteps.checked = false;
  includeReviewSteps.disabled = true;
  setStatus(message, tone);
}

function setSourceLabel(name, sample = null) {
  sourceLabel.textContent = name;
  for (const button of sampleButtons) button.setAttribute('aria-pressed', String(button === sample));
}

function setSourceFormat(format) {
  const isTwee = format === 'twee';
  sourceFormat.value = format;
  formatHelp.hidden = !isTwee;
  source.placeholder = isTwee ? 'Paste Twee 3 passages' : 'Paste StoryGraph v1 JSON';
  source.setAttribute('aria-describedby', isTwee ? 'privacy source-label format-help' : 'privacy source-label');
  if (isTwee) sourceFormat.setAttribute('aria-describedby', 'format-help');
  else sourceFormat.removeAttribute('aria-describedby');
}

function markEdited(name) {
  requestNumber += 1;
  checkButton.disabled = false;
  setSourceLabel(name);
  importFeedback.textContent = '';
  clearReport('Check the current story to refresh the results.');
}

function sceneName(id) {
  return sourceFormat.value === 'twee' ? tweePassageName(id) : id;
}

function sceneView(scene) {
  const card = element('article', '', 'scene');
  card.tabIndex = -1;
  card.append(element('strong', sceneName(scene.id)), element('p', scene.text));
  const targets = element('ol');
  for (const choice of scene.choices) {
    const row = element('li', choice.text + ' → ');
    row.append(element('code', sceneName(choice.target)));
    targets.append(row);
  }
  if (scene.ending) card.append(element('p', 'Ending'));
  else card.append(targets);
  sceneViews.set(scene.id, card);
  return card;
}

function expandScenes() {
  if (sceneList.childElementCount) return;
  const cards = [...scenes.values()].slice(0, 80).map(sceneView);
  sceneList.append(...cards);
  if (scenes.size > cards.length) {
    sceneList.append(element('p', 'Showing the first 80 scenes. Select a diagnostic to open its scene.', 'issue-footer'));
  }
}

function revealScene(sceneId, choice) {
  details.open = true;
  expandScenes();
  if (!sceneViews.has(sceneId)) sceneList.prepend(sceneView(scenes.get(sceneId)));
  if (selectedScene) {
    selectedScene.removeAttribute('data-selected');
    selectedScene.querySelector('[data-selected]')?.removeAttribute('data-selected');
  }
  const card = sceneViews.get(sceneId);
  card.setAttribute('data-selected', '');
  if (choice !== null) card.querySelectorAll('li')[choice - 1]?.setAttribute('data-selected', '');
  selectedScene = card;
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest' });
}

function renderDiagnostics(diagnostics) {
  issues.replaceChildren();
  for (const issue of diagnostics.slice(0, 60)) {
    const item = element('li', '', 'issue');
    const [label, fix] = labels[issue.code];
    item.append(element('strong', label), element('p', issue.message), element('p', fix, 'issue-footer'));
    if (scenes.has(issue.scene) && issue.code !== 'duplicate-scene') {
      const link = element('button', 'Inspect ' + sceneName(issue.scene), 'issue-link');
      link.type = 'button';
      link.addEventListener('click', () => revealScene(issue.scene, issue.choice));
      item.append(link);
    }
    issues.append(item);
  }
  if (diagnostics.length > 60) {
    issues.append(element('li', 'Showing the first 60 issues. Download JSON for the complete report.', 'issue-footer'));
  }
}

function renderResult(result) {
  const { story, valid } = result;
  const isTwee = sourceFormat.value === 'twee';
  const nameForScene = isTwee ? tweePassageName : (id) => id;
  const diagnostics = isTwee ? result.diagnostics.map((issue) => {
    if (issue.code === 'format') return issue;
    const message = issue.message.replace(/'([^']+)'/g, (_, id) => JSON.stringify(nameForScene(id)));
    return { ...issue, message };
  }) : result.diagnostics;
  latest = { result, diagnostics, nameForScene };
  downloadReview.disabled = false;
  includeReviewSteps.checked = false;
  includeReviewSteps.disabled = false;
  playableStory = valid ? story : undefined;
  exportPanel.hidden = !playableStory;
  scenes = new Map((story?.scenes ?? []).map((scene) => [scene.id, scene]));
  sceneViews = new Map();
  selectedScene = null;
  details.open = false;
  details.hidden = !story;
  sceneList.replaceChildren();
  metrics.replaceChildren();
  metrics.hidden = !story;
  if (story) {
    const countPairs = [
      ['Scenes', story.scenes.length],
      ['Choices', story.scenes.reduce((count, scene) => count + scene.choices.length, 0)],
      ['Endings', story.scenes.filter((scene) => scene.ending).length],
    ];
    for (const [label, count] of countPairs) {
      const cell = element('div');
      cell.append(element('dt', label), element('dd', String(count)));
      metrics.append(cell);
    }
    sceneSummary.textContent = 'Inspect scenes · Start: ' + sceneName(story.start);
  }
  renderDiagnostics(diagnostics);
  setStatus(
    valid
      ? 'Pass · Every scene is reachable and can reach an ending'
      : diagnostics.length + (diagnostics.length === 1 ? ' issue found' : ' issues found'),
    valid ? 'ok' : 'bad',
  );
  report.hidden = false;
  download.hidden = false;
}

function inspectTwee(draft) {
  try {
    return inspectStory(JSON.stringify(parseTwee(draft)));
  } catch (error) {
    return {
      story: null,
      valid: false,
      diagnostics: [{ code: 'format', message: error.message, scene: null, choice: null, target: null }],
    };
  }
}

function validate() {
  if (checkButton.disabled) return;
  const draft = source.value;
  if (!draft.trim()) {
    clearReport('Paste a story or open a JSON or .twee file to begin.', 'bad');
    return;
  }
  if (draft.length > maxBytes || new TextEncoder().encode(draft).length > maxBytes) {
    clearReport('Choose a story up to 1 MiB.', 'bad');
    return;
  }
  renderResult(sourceFormat.value === 'twee' ? inspectTwee(draft) : inspectStory(draft));
}

async function loadSource(path, name, button, format = 'json') {
  const current = ++requestNumber;
  checkButton.disabled = true;
  setSourceLabel('Loading example…');
  importFeedback.textContent = '';
  clearReport('Loading example…');
  try {
    const response = await fetch(new URL(path, import.meta.url));
    if (!response.ok) throw new Error('Example unavailable');
    const value = await response.text();
    if (current !== requestNumber) return;
    source.value = value;
    source.scrollTop = 0;
    setSourceFormat(format);
    setSourceLabel(name, button);
    checkButton.disabled = false;
    validate();
  } catch {
    if (current !== requestNumber) return;
    checkButton.disabled = false;
    setSourceLabel('Paste or open a story');
    clearReport('Example could not load. You can still paste or open a story.', 'bad');
  }
}

function loadBroken() {
  return loadSource('./broken.json', 'The Missing Signal · 3 intentional issues', brokenButton);
}

function loadTwee() {
  return loadSource('./example.twee', 'The Quiet Switchboard', tweeButton, 'twee');
}

brokenButton.addEventListener('click', loadBroken);
cleanButton.addEventListener('click', () => {
  void loadSource('../src/storygraph/data/example.json', 'One Light Before Dawn', cleanButton);
});
tweeButton.addEventListener('click', loadTwee);
document.querySelector('#pick-story').addEventListener('click', () => fileInput.click());
checkButton.addEventListener('click', validate);
details.addEventListener('toggle', () => { if (details.open) expandScenes(); });
source.addEventListener('input', () => markEdited('Edited story'));
sourceFormat.addEventListener('change', () => {
  setSourceFormat(sourceFormat.value);
  markEdited('Source format changed');
});
source.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    validate();
  }
});
function guessFileFormat(file) {
  if (/\.(?:twee|tw)$/i.test(file.name)) return 'twee';
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return 'json';
  return null;
}

async function importStory(file, format = guessFileFormat(file)) {
  const current = ++requestNumber;
  importFeedback.textContent = '';
  if (file.size > maxBytes) {
    checkButton.disabled = false;
    clearReport('Choose a story up to 1 MiB.', 'bad');
    return;
  }
  checkButton.disabled = true;
  clearReport('Reading story…');
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (current !== requestNumber) return;
    source.value = value;
    source.scrollTop = 0;
    if (format) setSourceFormat(format);
    setSourceLabel(file.name);
    checkButton.disabled = false;
    validate();
  } catch {
    if (current !== requestNumber) return;
    checkButton.disabled = false;
    clearReport('This file could not be read as UTF-8 text.', 'bad');
  }
}

fileInput.addEventListener('change', () => {
  const [file] = fileInput.files;
  fileInput.value = '';
  if (file) void importStory(file);
});

function isFileDrag(event) {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

function resetDropZone() {
  dragDepth = 0;
  dropZone.removeAttribute('data-dragging');
}

dropZone.addEventListener('dragenter', (event) => {
  if (!isFileDrag(event)) return;
  dragDepth += 1;
  dropZone.setAttribute('data-dragging', '');
});
dropZone.addEventListener('dragleave', () => {
  if (dragDepth > 0) dragDepth -= 1;
  if (dragDepth === 0) resetDropZone();
});
document.addEventListener('dragover', (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = dropZone.contains(event.target) ? 'copy' : 'none';
});
document.addEventListener('drop', (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  resetDropZone();
  if (!dropZone.contains(event.target)) return;
  const files = event.dataTransfer.files;
  if (files.length !== 1) {
    importFeedback.textContent = 'Drop one file at a time.';
    return;
  }
  const [file] = files;
  const format = guessFileFormat(file);
  if (!format) {
    importFeedback.textContent = 'Drop a .json, .twee, or .tw file.';
    return;
  }
  void importStory(file, format);
});
document.addEventListener('dragend', resetDropZone);

function downloadFile(contents, mime, filename) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const anchor = element('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

download.addEventListener('click', () => {
  if (!latest) return;
  const { result: { valid }, diagnostics } = latest;
  downloadFile(JSON.stringify({ valid, diagnostics }, null, 2) + '\n', 'application/json', 'storygraph-diagnostics.json');
});
downloadReview.addEventListener('click', () => {
  if (!latest) return;
  const html = buildReviewHtml(latest.result, {
    includeSteps: includeReviewSteps.checked,
    sceneName: latest.nameForScene,
  });
  downloadFile(html, 'text/html;charset=utf-8', 'storygraph-review.html');
});
exportButton.addEventListener('click', () => {
  if (playableStory) downloadFile(buildPlayableHtml(playableStory), 'text/html;charset=utf-8', 'storygraph-player.html');
});

void (new URLSearchParams(window.location.search).get('example') === 'twee' ? loadTwee() : loadBroken());
