import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildPlayableHtml } from './export.mjs';

test('standalone export preserves literal story text behind a policy for only the known player', () => {
  const story = {
    title: '夜航 </ScRiPt> 🌊',
    start: 'arrival',
    scenes: [
      { id: 'arrival', text: '<!-- 船 & 桥 -->\n路\u2028口\u2029', ending: false,
        choices: [{ text: '<b>去码头</b>', target: 'arrival' }] },
    ],
  };
  const html = buildPlayableHtml(story);
  const data = html.match(/<script type="application\/json" id="story">([^<]*)<\/script>/u)[1];
  assert.deepEqual(JSON.parse(data), story);
  assert.doesNotMatch(data, /[<\u2028\u2029]/u);

  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/u)[1];
  const digest = (body) => createHash('sha256').update(body).digest('base64');
  const script = html.match(/<script>([\s\S]*)<\/script>/u)[1];
  const style = html.match(/<style>([\s\S]*)<\/style>/u)[1];
  assert.equal(policy, ["default-src 'none'", "base-uri 'none'", "form-action 'none'",
    `script-src 'sha256-${digest(script)}'`, `style-src 'sha256-${digest(style)}'`].join('; '));
});
