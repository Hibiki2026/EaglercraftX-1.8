// One small request every 15s per open site tab; no separate room poll.
(() => {
  if(!/^(?:\/(?:index\.html)?|\/play\/(?:index\.html)?)$/.test(location.pathname)||!window.crypto?.getRandomValues)return;
  const randomId=()=>Array.from(window.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const id=randomId();
  let browser=id;
  try{
    const key='hibiki.online.browser.v1',stored=window.localStorage.getItem(key);
    if(/^[a-f0-9]{32}$/.test(stored||''))browser=stored;
    else{browser=randomId();window.localStorage.setItem(key,browser);}
  }catch{} // Private Safari/storage restrictions still allow per-tab counting.
  window.__lbPresenceId=id;
  const links=new Set();
  let inWorld=false,roomActive=false,started=false,pageGone=false,busy=false,pending=false;
  let seq=0,timer=null,epoch=0,badge=null,lastSite=null,lastRoom=0,view=null,menu=null;
  let wantsList=false,inviteAction=null;
  function show(label){
    if(!badge){
      badge=document.createElement('div');
      badge.id='lb-online-count';
      badge.style.cssText='position:fixed;right:max(10px,env(safe-area-inset-right));top:calc(env(safe-area-inset-top,0px) + 8px);z-index:2147482996;padding:5px 9px;border:1px solid #68cba5;border-radius:8px;background:#102c25e8;color:#d9ffec;font:600 12px/1.4 system-ui,sans-serif;pointer-events:none;user-select:none;text-align:right;white-space:nowrap';
      document.body?.append(badge);
    }
    badge.textContent=label;badge.hidden=false;
  }
  function hide(){if(badge)badge.hidden=true;}
  function redraw(){
    if(pageGone||view===null){hide();return;}
    if(inWorld){
      // Preserve the requested room count while playing multiplayer, but
      // don't place the site-wide visitor count over the game or inventory.
      if(roomActive&&view==='play')show(lastRoom>0?'● このワールド '+lastRoom+'人':'● ワールド人数確認中…');
      else hide();
      return;
    }
    // Place the count in the actual multiplayer control, not a fixed
    // overlay that can cover or move the game's buttons.
    if(menu?.kind==='title'&&typeof menu.setCount==='function')try{
      if(menu.setCount(lastSite)&&lastSite!==null){hide();return;}
    }catch{}
    // The multiplayer server selection screen (and unfamiliar front-end
    // menu variants) uses the compact non-interactive top-right badge.
    show(lastSite===null?'● オンライン人数を確認中…':'● オンライン '+lastSite+'人');
  }
  function request(path,action=null,list=false){
    return fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:path==='/online-leave',
      headers:{'X-Hibiki-Presence':id,'X-Hibiki-Browser':browser,
        'X-Hibiki-Presence-Seq':String(++seq),'X-Hibiki-Room-Active':roomActive?'1':'0',
        'X-Hibiki-Invites':'1',...(list?{'X-Hibiki-Invite-List':'1'}:{}),
        ...(action?{'X-Hibiki-Invite-Action':action.action,'X-Hibiki-Invite-Target':action.target}:{})}});
  }
  async function refresh(){
    if(!started||pageGone)return;
    clearTimeout(timer);
    if(busy){pending=true;return;}
    busy=true;pending=false;
    const current=epoch,requestedRoom=roomActive,action=inviteAction;
    inviteAction=null;
    try{
      const res=await request('/online-presence',action,wantsList);
      if(!res.ok)throw Error('presence');
      const count=await res.json();
      if(!Number.isSafeInteger(count.site)||count.site<1||!Number.isSafeInteger(count.room)||count.room<0)throw Error('count');
      if(!pageGone&&current===epoch){
        lastSite=count.site;
        lastRoom=requestedRoom&&roomActive?count.room:0;
        redraw();
        window.dispatchEvent(new CustomEvent('lb-invite-update',{detail:{...count,action:action?.action}}));
      }
    }catch{
      if(!pageGone&&current===epoch){
        lastSite=null;lastRoom=0;redraw();
        window.dispatchEvent(new CustomEvent('lb-invite-update',{detail:{failed:true,action:action?.action}}));
      }
    }finally{
      busy=false;
      if(!pageGone&&started){
        if(pending||current!==epoch)refresh();
        else timer=setTimeout(refresh,15000);
      }
    }
  }
  function reconcile(){
    const next=inWorld&&links.size>0;
    if(next===roomActive)return;
    roomActive=next;lastRoom=0;
    redraw();
    refresh();
  }
  function start(){
    if(started)return;
    started=true;
    redraw();
    refresh();
  }
  window.addEventListener('lb-invite-request',({detail})=>{
    if(!detail||pageGone)return;
    if(typeof detail.list==='boolean'){
      wantsList=detail.list;
      if(wantsList)refresh();
    }
    if(detail.action&&typeof detail.target==='string'&&!inviteAction){
      inviteAction={action:detail.action,target:detail.target};
      refresh();
    }
  });
  window.addEventListener('lb-online-link',({detail})=>{
    if(detail.active)links.add(detail.link);else links.delete(detail.link);
    reconcile();
  });
  window.addEventListener('lb-game-view',({detail})=>{
    inWorld=Boolean(detail.inWorld);view=detail.view||'menu';menu=detail.onlineMenu||null;
    reconcile();redraw();
  });
  window.addEventListener('pagehide',()=>{
    if(pageGone)return;
    pageGone=true;epoch++;pending=false;inviteAction=null;clearTimeout(timer);
    if(badge)badge.hidden=true;
    if(started)request('/online-leave').catch(()=>{});
  });
  window.addEventListener('pageshow',()=>{
    if(!pageGone)return;
    pageGone=false;epoch++;refresh();
  });
  document.addEventListener?.('visibilitychange',()=>{if(!document.hidden&&!pageGone)refresh();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
