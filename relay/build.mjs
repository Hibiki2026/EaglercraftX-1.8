import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';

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
replaceOnce('</head>', '<script>\n' + transport + '\n</script>\n</head>');
mkdirSync('dist/play', {recursive:true});
writeFileSync('dist/play/index.html', page);
copyFileSync('relay/home.html', 'dist/index.html');
