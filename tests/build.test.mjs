import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { assemble } from '../scripts/assemble.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { home, play } = assemble(read);

test('the signed offline payload is preserved exactly', () => {
  const original = read('index.html');
  for (const id of ['eaglercraftXClientSignature', 'eaglercraftXClientBundle']) {
    const tag = new RegExp('<script[^>]*id="' + id + '"[^>]*>[\\s\\S]*?</script>');
    const expected = original.match(tag);
    const actual = play.match(tag);
    assert.ok(expected && actual, 'missing ' + id);
    assert.equal(actual[0] === expected[0], true, id + ' changed');
  }
});

test('all inline executable scripts parse and the expected UI is present', () => {
  for (const html of [home, play]) {
    assert.doesNotMatch(html, /<!-- @(?:home|countdown)-/);
    for (const m of html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/g)) {
      if (!m[1].includes('application/octet-stream')) new Script(m[2]);
    }
  }
  for (const id of ['launch_countdown_screen', 'gameWillLaunchIn', 'launchCountdownNumber',
                    'launchCountdownProgress', 'skipCountdown', 'bootMenu']) {
    assert.equal(play.split('id="' + id + '"').length, 2);
  }
  assert.ok(play.includes('worldsDB: "worlds"'));
  assert.ok(play.includes('Hibiki Relay'));
  assert.ok(play.includes('window.addEventListener("pagehide"'));
  assert.ok(home.includes('中継先に接続OK'));
  assert.ok(home.includes('hibiki-save-check'));
  assert.ok(home.includes('navigator.clipboard'));
});

test('assembly is deterministic', () => {
  const rebuilt = assemble(read);
  assert.equal(rebuilt.home === home, true);
  assert.equal(rebuilt.play === play, true);
});
