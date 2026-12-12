// Pure HTML assembly; the signed game payload is never modified.
export function assemble(read) {
  function replaceOnce(text, anchor, replacement) {
    if (!anchor || text.indexOf(anchor) < 0 || text.indexOf(anchor) !== text.lastIndexOf(anchor)) {
      throw new Error('Unexpected or duplicated template anchor: ' + anchor.slice(0, 100));
    }
    return text.replace(anchor, () => replacement);
  }
  const scriptTag = body => '<script>' + body + '</script>';
  const styleTag = body => '<style>' + body + '</style>';
  const launcherTag = body => '<script type="text/javascript">' + body + '</script>';

  // The checked-in offline distribution is the immutable signed engine input.
  let play = read('index.html');
  const options = play.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
  const launcher = [...play.matchAll(/<script type="text\/javascript">([\s\S]*?)<\/script>/g)]
    .find(match => match[1].includes('window.__eaglerLaunchStage'));
  if (!options || !launcher) throw new Error('Cannot find the offline launcher scripts.');
  const marker = '// %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%';
  const configuredOptions = replaceOnce(read('client/launcher/options.js'), marker,
    read('client/network/config.js') + '\n' + marker);
  play = replaceOnce(play, options[0], launcherTag(configuredOptions));

  // These fragments share the original IIFE scope and execute in the same order.
  let startup = read('client/launcher/startup.js');
  for (const [anchor, file] of [
    ['  // @error-ui\n', 'client/launcher/error-ui.js'],
    ['  // @payload\n', 'client/launcher/payload.js'],
    ['  // @countdown\n', 'client/launcher/countdown.js'],
  ]) startup = replaceOnce(startup, anchor, read(file));

  // Keep the script blob available to the integrated server for shared worlds.
  startup = replaceOnce(startup,
    `      script.onload = function() {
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
  play = replaceOnce(play, launcher[0], launcherTag(startup));
  play = replaceOnce(play, '</head>', '<script>\n' + read('client/network/transport.js') + '\n</script>\n</head>');

  const countdown = replaceOnce(read('client/ui/countdown.html'), '<!-- @countdown-styles -->',
    styleTag(read('client/ui/countdown.css')));
  const original = play.match(/<div [^>]*id="launch_countdown_screen">[\s\S]*?<\/div>\s*(?=<\/body>)/);
  if (!original) throw new Error('Cannot find the offline countdown.');
  for (const id of ['launch_countdown_screen', 'gameWillLaunchIn', 'launchCountdownNumber',
                    'launchCountdownProgress', 'skipCountdown', 'bootMenu']) {
    if (countdown.split('id="' + id + '"').length !== 2 || !original[0].includes('id="' + id + '"')) {
      throw new Error('Missing or duplicate countdown control: ' + id);
    }
  }
  play = replaceOnce(play, original[0], countdown);

  let homeJs = read('client/home/index.js');
  for (const [anchor, file] of [
    ['// @connection-status\n', 'client/network/status.js'],
    ['// @share\n', 'client/home/share.js'],
    ['// @storage\n', 'client/home/storage.js'],
  ]) homeJs = replaceOnce(homeJs, anchor, read(file));
  let home = replaceOnce(read('client/ui/home.html'), '<!-- @home-styles -->', styleTag(read('client/ui/home.css')));
  home = replaceOnce(home, '<!-- @home-scripts -->', scriptTag(homeJs));
  return {home, play};
}
