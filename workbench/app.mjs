import { inspectStory } from './checker.mjs';
import { buildPlayableHtml } from './export.mjs';

const source = document.querySelector('#source');
const sourceLabel = document.querySelector('#source-label');
const status = document.querySelector('#status');
const report = document.querySelector('#report');
const metrics = document.querySelector('#metrics');
const issues = document.querySelector('#issues');
const details = document.querySelector('#scene-details');
const sceneSummary = document.querySelector('#scene-summary');
const sceneList = document.querySelector('#scene-list');
const brokenButton = document.querySelector('#load-broken');
const cleanButton = document.querySelector('#load-clean');
const download = document.querySelector('#download');
const exportPanel = document.querySelector('#playable-export');
const exportButton = document.querySelector('#export-html');
const checkButton = document.querySelector('#check');
const fileInput = document.querySelector('#story-file');
const maxBytes = 1024 * 1024;

const labels = {
  'broken-target': ['Broken choice', 'Point this choice to an existing scene, or add its missing destination.'],
  'duplicate-scene': ['Repeated scene ID', 'Give each scene a unique ID and update its incoming choices.'],
  'missing-start': ['Missing start scene', 'Set the story start to the ID of an existing scene.'],
  unreachable: ['Unreachable scene', 'Connect a choice on a reachable scene to this scene, or remove it.'],
  'no-ending': ['Branch without an ending', 'Add a route from this scene to an ending. Loops are allowed if they have an exit.'],
  format: ['Story format', 'Check the named field or JSON syntax in the editor.'],
};

let requestNumber = 0;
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
  setStatus(message, tone);
}

function setSourceLabel(name, sample = null) {
  sourceLabel.textContent = name;
  brokenButton.setAttribute('aria-pressed', String(sample === brokenButton));
  cleanButton.setAttribute('aria-pressed', String(sample === cleanButton));
}

function sceneView(scene) {
  const card = element('article', '', 'scene');
  card.tabIndex = -1;
  card.append(element('strong', scene.id), element('p', scene.text));
  const targets = element('ol');
  for (const choice of scene.choices) {
    const row = element('li', choice.text + ' → ');
    row.append(element('code', choice.target));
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
      const link = element('button', 'Inspect ' + issue.scene, 'issue-link');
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
  const { story, valid, diagnostics } = result;
  latest = { valid, diagnostics };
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
    sceneSummary.textContent = 'Inspect scenes · Start: ' + story.start;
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

function validate() {
  if (checkButton.disabled) return;
  const draft = source.value;
  if (!draft.trim()) {
    clearReport('Paste a story or open a JSON file to begin.', 'bad');
    return;
  }
  if (draft.length > maxBytes || new TextEncoder().encode(draft).length > maxBytes) {
    clearReport('Choose story JSON up to 1 MiB.', 'bad');
    return;
  }
  renderResult(inspectStory(draft));
}

async function loadSource(path, name, button) {
  const current = ++requestNumber;
  checkButton.disabled = true;
  clearReport('Loading example…');
  try {
    const response = await fetch(new URL(path, import.meta.url));
    if (!response.ok) throw new Error('Example unavailable');
    const value = await response.text();
    if (current !== requestNumber) return;
    source.value = value;
    source.scrollTop = 0;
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

brokenButton.addEventListener('click', loadBroken);
cleanButton.addEventListener('click', () => {
  void loadSource('../src/storygraph/data/example.json', 'One Light Before Dawn', cleanButton);
});
document.querySelector('#pick-story').addEventListener('click', () => fileInput.click());
checkButton.addEventListener('click', validate);
details.addEventListener('toggle', () => { if (details.open) expandScenes(); });
source.addEventListener('input', () => {
  requestNumber += 1;
  checkButton.disabled = false;
  setSourceLabel('Edited story');
  clearReport('Story changed. Check the edited JSON.');
});
source.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    validate();
  }
});
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  const current = ++requestNumber;
  if (file.size > maxBytes) {
    checkButton.disabled = false;
    clearReport('Choose story JSON up to 1 MiB.', 'bad');
    return;
  }
  checkButton.disabled = true;
  clearReport('Reading story…');
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (current !== requestNumber) return;
    source.value = value;
    source.scrollTop = 0;
    setSourceLabel(file.name);
    checkButton.disabled = false;
    validate();
  } catch {
    if (current !== requestNumber) return;
    checkButton.disabled = false;
    clearReport('This file could not be read as UTF-8 JSON.', 'bad');
  }
});
function downloadFile(contents, mime, filename) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const anchor = element('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

download.addEventListener('click', () => {
  if (latest) downloadFile(JSON.stringify(latest, null, 2) + '\n', 'application/json', 'storygraph-diagnostics.json');
});
exportButton.addEventListener('click', () => {
  if (playableStory) downloadFile(buildPlayableHtml(playableStory), 'text/html;charset=utf-8', 'storygraph-player.html');
});

void loadBroken();
