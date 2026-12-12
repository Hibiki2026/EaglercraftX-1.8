import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';

execFileSync(process.execPath, ['--test', 'tests/chappy-core.test.mjs', 'tests/touch-display.test.mjs'], {stdio:'inherit'});

// Adapt only the dedicated site's launcher, keeping the offline file and its
// signed payload intact. Fail the build if an upstream launcher changes.
let page = readFileSync('index.html', 'utf8');
function replaceOnce(anchor, replacement) {
  if (page.indexOf(anchor) < 0 || page.indexOf(anchor) !== page.lastIndexOf(anchor)) {
    throw new Error('Unexpected offline launcher. Check relay/build.mjs.');
  }
  page = page.replace(anchor, () => replacement);
}
const config = readFileSync('relay/config.js', 'utf8');
const marker = '// %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%';
replaceOnce(marker, config + '\n' + marker);
replaceOnce(`      script.onload = function() {
        if (gameScriptURL) { URL.revokeObjectURL(gameScriptURL); gameScriptURL = null; }`,
`      // The integrated server fetches script.src later, when a world is opened.
      // Keep the blob valid for the document lifetime (including bfcache restores).
      window.addEventListener("pagehide", function(event) {
        if (!event.persisted && gameScriptURL) {
          URL.revokeObjectURL(gameScriptURL);
          gameScriptURL = null;
        }
      });
      script.onload = function() {`);
const transport = readFileSync('relay/transport.js', 'utf8');
const theme = readFileSync('relay/game-theme.js', 'utf8');
replaceOnce('</head>', '<script>\n' + theme + '\n</script>\n</head>');
const companion = readFileSync('relay/chappy.js', 'utf8');
const touchDisplay = readFileSync('relay/touch-display.js', 'utf8');
replaceOnce('</head>', '<script>\n' + transport + '\n</script>\n<script>\n' + companion + '\n</script>\n<script>\n' + touchDisplay + '\n</script>\n</head>');
// The countdown is the sole child of game_frame in the signed offline page.
// Keep its IDs and existing timers, including the early launch and boot actions.
const countdown = readFileSync('relay/countdown.html', 'utf8');
const original = page.match(/<div [^>]*id="launch_countdown_screen">[\s\S]*?<\/div>\s*(?=<\/body>)/);
if (!original) throw new Error('Cannot find the offline countdown.');
for (const id of ['launch_countdown_screen', 'gameWillLaunchIn', 'launchCountdownNumber',
                  'launchCountdownProgress', 'skipCountdown', 'bootMenu']) {
  if (countdown.split('id="' + id + '"').length !== 2 || !original[0].includes('id="' + id + '"')) {
    throw new Error('Missing or duplicate countdown control: ' + id);
  }
}
replaceOnce(original[0], countdown);
mkdirSync('dist/play', {recursive:true});
writeFileSync('dist/play/index.html', page);
copyFileSync('relay/home.html', 'dist/index.html');
