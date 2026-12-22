import {inputScript} from './game-input.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// Verify the real signed bundle offsets before deploying an optimized client.
// Run serially to limit build-time memory on small instances.
execFileSync(process.execPath, ['--test', '--test-concurrency=1',
  'tests/chappy-core.test.mjs', 'tests/touch-display.test.mjs',
  'tests/terrain.test.mjs', 'tests/relay-burst.test.mjs', 'tests/online.test.mjs',
  'tests/game-input.test.mjs', 'tests/invites.test.mjs'], {stdio:'inherit'});

// Adapt only the dedicated site's launcher, keeping the offline file and its
// signed payload intact. Fail the build if an upstream launcher changes.
let page = readFileSync('index.html', 'utf8');
function replaceOnce(anchor, replacement) {
  if (page.indexOf(anchor) < 0 || page.indexOf(anchor) !== page.lastIndexOf(anchor)) {
    throw new Error('Unexpected offline launcher. Check relay/build.mjs.');
  }
  page = page.replace(anchor, () => replacement);
}
replaceOnce('URL.createObjectURL(scriptBlob)', 'URL.createObjectURL(' + inputScript(page) + ')');
replaceOnce('</head>', '<script>\n' + readFileSync('relay/chat-input.js','utf8') + '\n</script>\n</head>');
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
replaceOnce('</head>', '<script>\n' + readFileSync('relay/controls.js','utf8') + '\n</script>\n</head>');
const theme = readFileSync('relay/game-theme.js', 'utf8');
replaceOnce('</head>', '<script>\n' + readFileSync('relay/light.js','utf8') + '\n</script>\n</head>');
replaceOnce('</head>', '<script>\n' + theme + '\n</script>\n</head>');
const companion = readFileSync('relay/chappy.js', 'utf8');
const touchDisplay = readFileSync('relay/touch-display.js', 'utf8');
const onlineUI = '<script>\n'+readFileSync('relay/invites.js','utf8')+'\n</script>\n<script>\n'+readFileSync('relay/online.js','utf8')+'\n</script>\n';
replaceOnce('</head>', onlineUI+'</head>');
replaceOnce('</head>', '<script>\n' + transport + '\n</script>\n<script>\n' + companion + '\n</script>\n<script>\n' + touchDisplay + '\n</script>\n</head>');
// Stream the interactive launcher before the large embedded resources.
const countdown = readFileSync('relay/countdown.html','utf8');
const original = page.match(/<div [^>]*id="launch_countdown_screen">[\s\S]*?<\/div>\s*(?=<\/body>)/);
if (!original) throw new Error('Missing launcher');
const resources = page.match(/<script type="application\/octet-stream"[^>]*>[^<]*<\/script>/g);
if(resources?.length!==2) throw new Error('Unexpected payload count');
for(const tag of resources) replaceOnce(tag,'');
replaceOnce(original[0],countdown+'\n'+resources.join('\n'));
function section(start,end,replacement){
  const a=page.indexOf(start), b=page.indexOf(end,a);
  if(a<0 || b<=a) throw new Error('Unexpected launcher: '+start);
  replaceOnce(page.slice(a,b),replacement);
}
section('      var screen = document.getElementById("launch_countdown_screen");',
        '      document.body.style.backgroundColor','      window.lbStart();\n');
section('    var number = document.getElementById("launchCountdownNumber");',
        '    window.addEventListener("error"', '');
section('    payloadPromise.catch(function(error)', '  }\n  if (document.readyState',
        '    launch(new URLSearchParams(location.search).get("boot")==="1");\n');
mkdirSync('dist/play', {recursive:true});
writeFileSync('dist/play/index.html', page);
const home=readFileSync('relay/home.html','utf8');
if(!home.includes('</head>'))throw Error('Missing home head');
writeFileSync('dist/index.html',home.replace('</head>',()=>onlineUI+'</head>'));
