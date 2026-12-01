const ui = Object.fromEntries([
  "phase", "restart", "notice", "location", "scene-text", "choices", "outcome",
  "route", "alternate", "copy", "replay", "share-fallback", "share-url", "share-status",
].map(id => [id, document.getElementById(id)]));

const locations = {
  arrival: "The ticket office",
  signal_room: "The signal room",
  broadcast: "The public dock",
  lantern: "The stone steps",
};
const shareLimit = 128;
let story;
let scenes;
let current;
let choicesTaken = [];
let visited = [];

function label(scene) {
  return locations[scene.id] ?? scene.id;
}

function resetRoute() {
  current = scenes.get(story.start);
  choicesTaken = [];
  visited = [current];
}

function openFragment(focus = false) {
  resetRoute();
  ui.notice.hidden = true;
  const raw = window.location.hash;
  if (raw.startsWith("#route")) {
    if (!/^#route=[1-9]\d?(?:-[1-9]\d?){0,127}$/.test(raw)) {
      showInvalidLink();
    } else {
      for (const number of raw.slice("#route=".length).split("-").map(Number)) {
        const scene = scenes.get(current.choices?.[number - 1]?.target);
        if (!scene) {
          showInvalidLink();
          break;
        }
        choicesTaken.push(number);
        current = scene;
        visited.push(scene);
      }
      if (!current.ending) showInvalidLink();
    }
  }
  render(focus);
}

function showInvalidLink() {
  resetRoute();
  ui.notice.textContent = "This route link could not be opened. You can start here.";
  ui.notice.hidden = false;
}

function makeChoice(choiceNumber) {
  const choice = current?.choices?.[choiceNumber - 1];
  if (!choice || current.ending) return;
  current = scenes.get(choice.target);
  choicesTaken.push(choiceNumber);
  visited.push(current);
  ui.notice.hidden = true;
  render(true);
}

function makeChoiceButton(choice, index) {
  const button = document.createElement("button");
  const shortcut = document.createElement("kbd");
  const caption = document.createElement("span");
  const arrow = document.createElement("span");
  const choiceNumber = index + 1;

  button.className = "choice";
  button.type = "button";
  button.setAttribute("aria-keyshortcuts", String(choiceNumber));
  button.addEventListener("click", () => makeChoice(choiceNumber));
  shortcut.textContent = String(choiceNumber);
  shortcut.setAttribute("aria-hidden", "true");
  caption.textContent = choice.text;
  arrow.className = "direction";
  arrow.textContent = "↗";
  arrow.setAttribute("aria-hidden", "true");
  button.append(shortcut, caption, arrow);
  return button;
}

function render(focus) {
  ui.location.textContent = label(current);
  ui["scene-text"].textContent = current.text;
  ui.phase.textContent = current.ending ? "Ending" : "Story";
  ui.restart.hidden = choicesTaken.length === 0 || Boolean(current.ending);
  ui.outcome.hidden = !current.ending;
  ui.choices.replaceChildren(...(current.choices ?? []).map(makeChoiceButton));
  ui["share-fallback"].hidden = true;
  ui["share-status"].textContent = "";
  if (current.ending) {
    ui.route.replaceChildren(...visited.map(scene => {
      const stop = document.createElement("li");
      stop.textContent = label(scene);
      return stop;
    }));
    const otherEndings = story.scenes.filter(scene => scene.ending && scene.id !== current.id);
    ui.alternate.textContent = otherEndings.length === 1
      ? "There is one other ending."
      : otherEndings.length > 1 ? `There are ${otherEndings.length} other endings.` : "";
    ui.copy.disabled = choicesTaken.length > shareLimit;
    if (ui.copy.disabled) ui["share-status"].textContent = "This route is too long to share.";
  }
  if (focus) ui.location.focus();
}

function startOver() {
  const url = new URL(window.location.href);
  url.hash = "";
  window.history.replaceState(null, "", url);
  openFragment(true);
}

async function copyRoute() {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = `route=${choicesTaken.join("-")}`;
  try {
    await navigator.clipboard.writeText(url.href);
    ui["share-status"].textContent = "Route link copied.";
  } catch {
    ui["share-url"].value = url.href;
    ui["share-fallback"].hidden = false;
    ui["share-url"].focus();
    ui["share-url"].select();
  }
}

async function loadStory() {
  try {
    const response = await fetch(new URL("../src/storygraph/data/example.json", import.meta.url));
    if (!response.ok) throw new Error("Story unavailable");
    story = await response.json();
    scenes = new Map(story.scenes.map(scene => [scene.id, scene]));
    if (!scenes.has(story.start)) throw new Error("Story start missing");
    openFragment();

    ui.restart.addEventListener("click", startOver);
    ui.replay.addEventListener("click", startOver);
    ui.copy.addEventListener("click", copyRoute);
    window.addEventListener("hashchange", () => openFragment(true));
    window.addEventListener("keydown", event => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (/^[1-9]$/.test(event.key) && current.choices?.[Number(event.key) - 1]) {
        event.preventDefault();
        makeChoice(Number(event.key));
      }
    });
  } catch {
    ui.location.textContent = "The story could not load";
    ui["scene-text"].textContent = "Reload this page to try again.";
  }
}

loadStory();
