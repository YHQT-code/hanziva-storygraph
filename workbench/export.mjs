const playerStyle = `
:root { color-scheme: light; font: 17px/1.65 system-ui, sans-serif; background: #f6f2e8; color: #1e2b22; }
* { box-sizing: border-box; }
body { margin: 0; padding: clamp(1rem, 5vw, 3rem); }
main { max-width: 42rem; margin: 4vh auto 0; background: #fffdf7; border: 1px solid #c8cdbe; border-radius: 15px; padding: clamp(1rem, 5vw, 3rem); }
h1 { margin: 0 0 1rem; font: 500 clamp(2rem, 7vw, 4rem)/1.1 Georgia, serif; letter-spacing: -.035em; }
h1, #scene, button { overflow-wrap: anywhere; white-space: pre-wrap; }
#scene { margin: 0; }
#choices { list-style: none; padding: 0; display: grid; gap: .6rem; margin: 1.5rem 0 0; }
#choices:empty { display: none; }
button { min-height: 44px; font: inherit; line-height: 1.4; text-align: start; color: #18543b; background: #edf4e8; border: 1px solid #a3b5a3; border-radius: 8px; padding: .5rem .8rem; cursor: pointer; }
#choices button { width: 100%; }
button:hover { border-color: #18543b; background: #dcebdd; }
:focus-visible { outline: 3px solid #18543b; outline-offset: 3px; }
#ending { margin: 1rem 0 0; color: #18543b; font-weight: 700; }
footer { max-width: 42rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; margin: 1rem auto; color: #4d5c50; font-size: .85rem; }
footer a { color: inherit; text-underline-offset: .2em; }
`;

const playerScript = `
const story = JSON.parse(document.getElementById('story').textContent);
const scenes = new Map(story.scenes.map((scene) => [scene.id, scene]));
const prose = document.getElementById('scene');
const choices = document.getElementById('choices');
const ending = document.getElementById('ending');

document.title = story.title;
document.getElementById('title').textContent = story.title;

function showScene(id, moveFocus = true) {
  const scene = scenes.get(id);
  prose.textContent = scene.text;
  choices.replaceChildren();
  ending.hidden = !scene.ending;
  for (const choice of scene.choices) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dir = 'auto';
    button.textContent = choice.text;
    button.addEventListener('click', () => showScene(choice.target));
    item.append(button);
    choices.append(item);
  }
  if (moveFocus) prose.focus();
}

document.getElementById('restart').addEventListener('click', () => showScene(story.start));
showScene(story.start, false);
`;

// A regression test checks the hashes against the exact inline style and script.
const styleHash = 'CN+z84VpqZ77c5DB/GfwrtKu3RXpkfoCx1uSSV4UXz8=';
const scriptHash = 'qXkzBZto1TVIzzgb85LUPWSnm6jqwctU/7lEIFI7Fgs=';

export function buildPlayableHtml(story) {
  // The HTML tokenizer recognizes script end tags even inside JSON strings.
  const data = JSON.stringify(story).replace(/[<\u2028\u2029]/g, (character) =>
    '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-${scriptHash}'; style-src 'sha256-${styleHash}'">
  <title>StoryGraph player</title>
  <style>${playerStyle}</style>
</head>
<body>
  <main>
    <h1 id="title" dir="auto"></h1>
    <p id="scene" dir="auto" tabindex="-1"></p>
    <ul id="choices" aria-label="Choices"></ul>
    <p id="ending" hidden>End of this route.</p>
    <noscript><p>Enable JavaScript in your browser to play this story.</p></noscript>
  </main>
  <footer>
    <button type="button" id="restart">Restart story</button>
    <a href="https://github.com/YHQT-code/hanziva-storygraph" rel="noreferrer">Made with StoryGraph</a>
  </footer>
  <script type="application/json" id="story">${data}</script>
  <script>${playerScript}</script>
</body>
</html>
`;
}
