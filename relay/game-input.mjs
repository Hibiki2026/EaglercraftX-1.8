import {createHash} from 'node:crypto';

// The stock touch HUD uses the same flag for drawing and hit testing. Keep
// its keyboard for native text forms and its back button for containers.
export function installTouchFilter() {
  if (typeof window === 'undefined') return;
  const setControl = FKM;
  FKM = function(control, overlay, enabled) {
    return setControl(control, overlay, overlay.ceB?.lbHideTouch ? 0 : enabled);
  };
}

// Only the exact signed u53 build has these screen, world and text-field names.
// Gv6 finishes initGui here, even when the game's screenChanged plugin is off.
// This callback runs on screen changes, never on the render or server tick.
export function screenChanged(client) {
  if (typeof window === 'undefined') return;
  const screen = client.gG;
  const inWorld = !!(client.dv && client.bP);
  const chat = inWorld && screen instanceof Of && screen.zV;
  const view = !inWorld ? 'menu' : !screen ? 'play' : chat ? 'chat' :
    screen instanceof AYQ ? 'inventory' : 'menu';
  const form = screen && !chat && Object.values(screen).some(field => field instanceof I3);
  const hideTouch = view !== 'play' && !(screen instanceof NS) && !form;
  if (client.lbHideTouch !== hideTouch) {
    client.lbHideTouch = hideTouch;
    // Force the client to reselect controls even between two GUI screens.
    K2O = null;
  }
  const detail = {view};
  if (view === 'chat' || view === 'inventory') {
    // The same transition used by the game's Back action. Never type E in
    // creative search or submit a draft as a way to dismiss the keyboard.
    detail.close = () => {
      if (client.gG !== screen || !client.bP || !client.dv) return;
      $rt_startThread(() => Gv6(client,null));
    };
  }
  if (chat) {
    // GuiChat still handles history, command completion, closing and sending.
    // Re-read the field after resize, since initGui can recreate it.
    let current = chat;
    function activeField() {
      if (client.gG !== screen || !screen.zV) return null;
      if (screen.zV !== current) {
        // Opening the software keyboard can rebuild the same GuiChat.
        screen.zV.e2 = current.e2;
        screen.zV.jf = current.jf;
        screen.zV.ty = current.ty;
        current = screen.zV;
      }
      return current;
    }
    detail.chat = {
      limit: chat.DV,
      read() {
        const field = activeField();
        return field ? $rt_ustr(field.e2) : null;
      },
      write(text, cursor) {
        const field = activeField();
        if (!field || text.length > field.DV) return false;
        field.e2 = $rt_str(text);
        field.jf = field.ty = Math.max(0, Math.min(cursor, text.length));
        field.Pl = 0;
        screen.cvh = screen.dqh = 0;
        return true;
      }
    };
  }
  window.dispatchEvent(new CustomEvent('lb-game-view', {detail}));
}

export function inputScript(page) {
  const bundle = page.match(/id="eaglercraftXClientBundle">[^,]+,([^<]+)/);
  if (!bundle || createHash('sha256').update(Buffer.from(bundle[1], 'base64')).digest('hex') !==
      '722aece1a27cddc5a4c04f71a81f3d4a915f41a31c8a1608992517061d6ac5e1') return 'scriptBlob';
  // UTF-8 byte offset before l=HGf.bFB;b=a.gG; and before all terrain edits.
  const start = 639805, pos = 642971;
  const filter = '(' + installTouchFilter.toString() + ')();';
  const hook = 'try{(' + screenChanged.toString() + ')(a);}catch(lbError){console.warn("Chat UI",lbError);}';
  return 'new Blob([scriptBlob.slice(0,' + start + '),' + JSON.stringify(filter) +
    ',scriptBlob.slice(' + start + ',' + pos + '),' + JSON.stringify(hook) +
    ',scriptBlob.slice(' + pos + ')],{type:scriptBlob.type})';
}
