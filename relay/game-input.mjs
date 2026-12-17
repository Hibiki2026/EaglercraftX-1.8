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

// Discover only the GUI's shallow button list at screen transitions. The
// u53 runtime uses Java strings and Java arrays wrapped in a data property.
// Do not scan the world, entities, or render loop, or depend on button coordinates.
export function onlineMenuDetails(screen,client){
  if(!screen)return null;
  const strType=$rt_str('')?.constructor;
  function string(value){
    if(typeof value==='string')return value;
    if(value&&value.constructor===strType)try{return $rt_ustr(value);}catch{}
    return '';
  }
  const candidates=new Set();
  const fields=Object.values(screen).slice(0,80);
  function addArray(value){
    const list=Array.isArray(value)?value:Array.isArray(value?.data)?value.data:null;
    if(list)for(let i=0;i<Math.min(list.length,80);i++)if(list[i]&&typeof list[i]==='object')candidates.add(list[i]);
  }
  for(const field of fields){
    if(!field||typeof field!=='object'||field===client)continue;
    candidates.add(field);addArray(field);
    for(const nested of Object.values(field).slice(0,32))addArray(nested);
  }
  const labels=[];
  for(const candidate of candidates){
    const fields=Object.entries(candidate).slice(0,40);
    // Buttons have position, dimensions and ID; don't mistake a menu title
    // or a server list's address/name for a clickable control.
    if(fields.filter(([,v])=>typeof v==='number'&&Number.isFinite(v)).length<4)continue;
    for(const [key,value] of fields){
      const label=string(value);
      if(!label||label.length>100)continue;
      labels.push(label);
      const multiplayer=label.match(/^(マルチプレイ(?:ヤー)?|Multiplayer)(?:\s*[（(](?:オンライン|Online)\s*\d+(?:人)?[）)])?$/i);
      if(multiplayer){
        const base=multiplayer[1],native=typeof value==='string';
        return {kind:'title',setCount(count){
          if(client.gG!==screen)return false;
          const current=string(candidate[key]);
          if(!current||!current.startsWith(base))return false;
          const ja=/^マルチ/.test(base);
          const text=Number.isSafeInteger(count)&&count>=0?
            base+(ja?'（オンライン '+count+'人）':' (Online '+count+')'):base;
          candidate[key]=native?text:$rt_str(text);
          return true;
        }};
      }
    }
  }
  const name=screen.constructor?.$meta?.name||'';
  if(/Gui(?:Multiplayer|ScreenServerList|ScreenAddServer|ScreenDirectConnect)/.test(name)||
    labels.some(label=>/^(?:サーバーを追加|サーバーに接続|サーバーに参加|ダイレクト接続|直接接続|共有ワールドに参加|Join Server|Add Server|Direct Connect|Join Shared World)$/i.test(label)))
    return {kind:'multiplayer'};
  return null;
}

// Only the exact signed u53 build has these screen, world and text-field names.
// Gv6 finishes initGui here, even when the game's screenChanged plugin is off.
// This callback runs on screen changes, never on the render or server tick.
export function screenChanged(client,detectOnlineMenu) {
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
  const detail = {view,inWorld};
  if(!inWorld&&typeof detectOnlineMenu==='function')try{
    detail.onlineMenu=detectOnlineMenu(screen,client);
  }catch{} // A menu variant must never interfere with GUI or Japanese input.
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
  const hook = 'try{(' + screenChanged.toString() + ')(a,(' + onlineMenuDetails.toString() + '));}catch(lbError){console.warn("Chat UI",lbError);}';
  return 'new Blob([scriptBlob.slice(0,' + start + '),' + JSON.stringify(filter) +
    ',scriptBlob.slice(' + start + ',' + pos + '),' + JSON.stringify(hook) +
    ',scriptBlob.slice(' + pos + ')],{type:scriptBlob.type})';
}
