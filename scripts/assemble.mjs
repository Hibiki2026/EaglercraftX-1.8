import {inputScript} from '../relay/game-input.mjs';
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
  const theme = read('client/ui/theme.css');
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
    ['    // @launch-buttons\n', 'client/input/launch-buttons.js'],
    ['    // @error-events\n', 'client/launcher/error-events.js'],
  ]) startup = replaceOnce(startup, anchor, read(file));

  startup = replaceOnce(startup, 'URL.createObjectURL(scriptBlob)', 'URL.createObjectURL(' + inputScript(play) + ')');
  play = replaceOnce(play, launcher[0], launcherTag(startup));
  play = replaceOnce(play, '</head>', scriptTag(read('relay/chat-input.js')) + '\n</head>');
  play = replaceOnce(play, '</head>', '<script>\n' + read('client/network/transport.js') + '\n</script>\n</head>');
  play = replaceOnce(play, '</head>', scriptTag(read('client/ui/game-theme.js')) + '\n</head>');
  play = replaceOnce(play, '</head>', scriptTag(read('relay/chappy.js')) + '\n</head>');
  play = replaceOnce(play, '</head>', scriptTag(read('relay/touch-display.js')) + '\n</head>');

  play = replaceOnce(play, '<title>EaglercraftX 1.8</title>', '<title>EaglercraftX 1.8 | LINK BASE GAMES</title>');
  const countdown = replaceOnce(read('client/ui/countdown.html'), '<!-- @countdown-styles -->',
    '');
  play = replaceOnce(play, '</head>', styleTag(theme + read('client/ui/countdown.css')) + '</head>');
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
  let home = replaceOnce(read('client/ui/home.html'), '<!-- @home-styles -->', styleTag(theme + read('client/ui/home.css')));
  home = replaceOnce(home, '<!-- @home-scripts -->', scriptTag(homeJs));
  return {home, play};
}
