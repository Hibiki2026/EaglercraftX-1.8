// A small, persistent, touch-friendly inbox. Network traffic shares online.js's
// existing heartbeat; only an explicit button press makes an extra request.
(() => {
  if(!/^(?:\/(?:index\.html)?|\/play\/(?:index\.html)?)$/.test(location.pathname))return;
  const isGame=location.pathname.startsWith('/play/');
  const errors={offline:'相手は現在オフラインです。',already:'すでに招待しています。少し待ってください。',busy:'招待が混み合っています。少し待ってください。',unavailable:'この招待は終了しました。'};
  let root,open=false,site=0,peers=[],me='',items=[],status='',busy=false;
  let gameView=null,saveId=null,saving=false,signature='';
  const send=(detail)=>window.dispatchEvent(new CustomEvent('lb-invite-request',{detail}));
  function action(kind,id){
    if(busy)return;
    status='';busy=true;send({action:kind,target:id});render();
  }
  // Same Escape key path as the existing mobile pause control. The native
  // game owns its save/quit operation; don't reload, unload or discard a world.
  function openPause(){
    for(const type of ['keydown','keyup']){
      const e=new KeyboardEvent(type,{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true});
      for(const k of ['keyCode','which'])if(e[k]!==27)Object.defineProperty(e,k,{value:27});
      window.dispatchEvent(e);
    }
  }
  function finish(id){
    if(busy)return;
    if(!isGame||gameView?.inWorld===false){
      if(isGame&&!['title','multiplayer'].includes(gameView?.onlineMenu?.kind)){status='タイトル画面に戻ってからもう一度押してください。';render();return;}
      action('ready',id);return;
    }
    if(gameView?.inWorld!==true){status='ゲームの読み込みが終わるまでお待ちください。';render();return;}
    saveId=id;saving=true;
    status='ゲーム内の「セーブしてタイトルへ戻る」または「切断」を押してください。';
    // Never dismiss chat or text entry automatically. Escape only in gameplay.
    if(gameView.view==='play')openPause();
    else if(gameView.view!=='menu')status='今の画面を閉じて、ポーズメニューの「セーブしてタイトルへ戻る」を押してください。';
    render();
  }
  function node(tag,text,cls){
    const e=document.createElement(tag);
    if(text)e.textContent=text;
    if(cls)e.className=cls;
    return e;
  }
  function button(parent,label,fn,primary=false){
    const b=node('button',label,primary?'lb-invite-primary':'');
    b.type='button';b.disabled=busy;b.onclick=()=>{b.blur();fn();};parent.append(b);return b;
  }
  function mount(){
    if(!document.body)return;
    if(root){if(root.isConnected===false)document.body.append(root);return;}
    const css=node('style');
    css.textContent=`
      #lb-invite{position:fixed;right:max(8px,env(safe-area-inset-right));top:calc(env(safe-area-inset-top,0px) + 44px);z-index:2147483004;max-width:min(292px,91vw);font:600 13px/1.4 system-ui,sans-serif;color:#eafff5;text-align:left;touch-action:manipulation;user-select:none}
      #lb-invite[hidden]{display:none!important}
      #lb-invite button{font:inherit;color:inherit;background:#173d38;min-height:34px;border:1px solid #69b69f;border-radius:7px;padding:6px 10px;cursor:pointer;touch-action:manipulation;white-space:normal}
      #lb-invite button:disabled{opacity:.52;cursor:default}
      #lb-invite .lb-invite-primary{background:#81edc2;color:#062b20;border-color:#81edc2}
      #lb-invite .lb-invite-card{background:#102c25f5;border:1px solid #69b69f;border-radius:10px;padding:9px;box-shadow:0 4px 14px #0005;margin-top:5px;max-height:min(47vh,330px);overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
      #lb-invite .lb-invite-title{font-weight:800;font-size:14px;margin-bottom:6px}
      #lb-invite .lb-invite-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:7px 0 0}
      #lb-invite .lb-invite-line{margin-top:6px;overflow-wrap:anywhere}
      #lb-invite .lb-invite-message{color:#ffe5a7;margin:5px 0 0}
      #lb-invite .lb-invite-peer{display:flex;justify-content:space-between;gap:6px;align-items:center;padding:5px 0;border-top:1px solid #33564d}
      #lb-invite code{display:block;user-select:text;font-size:17px;color:#b2ffde;overflow-wrap:anywhere}
    `;
    document.head.append(css);
    root=node('section');root.id='lb-invite';root.hidden=true;root.setAttribute('aria-label','一緒に遊ぶ招待');
    for(const type of ['pointerdown','pointerup','pointermove','mousedown','mouseup','mousemove','touchstart','touchmove','touchend','click','contextmenu','keydown','keyup','wheel']){
      root.addEventListener(type,e=>{e.stopPropagation();if(type==='contextmenu')e.preventDefault();});
    }
    document.body.append(root);
  }
  function render(){
    mount();if(!root)return;
    const next=JSON.stringify([open,site,open?peers:[],me,items,status,busy,saveId,saving,gameView?.inWorld,gameView?.view,gameView?.onlineMenu?.kind]);
    if(next===signature)return;signature=next;
    root.hidden=!(site>1||items.length||open||status);
    root.replaceChildren();
    if(site>1||open){
      button(root,open?'招待一覧を閉じる':'一緒に遊ぶ'+(site>1?'（'+(site-1)+'人）':''),()=>{
        open=!open;status='';send({list:open});render();
      },true);
    }
    if(open){
      const card=node('div',null,'lb-invite-card');
      card.append(node('div','オンラインの人','lb-invite-title'));
      if(me)card.append(node('div','あなた：'+me,'lb-invite-line'));
      if(!peers.length)card.append(node('div',site>1?'確認中…':'ほかにオンラインの人はいません。','lb-invite-line'));
      for(const peer of peers){
        const row=node('div',null,'lb-invite-peer');
        row.append(node('span',peer.name));
        button(row,'招待',()=>action('send',peer.id));card.append(row);
      }
      root.append(card);
    }
    const visibleItems=items.filter(item=>!item.hidden);
    if(visibleItems.length||status){
      const card=node('div',null,'lb-invite-card');card.setAttribute('aria-live','polite');
      for(const item of visibleItems){
        const line=node('div',null,'lb-invite-line');
        const row=node('div',null,'lb-invite-row');
        if(item.incoming&&item.state==='pending'){
          line.append(node('div',item.peer+'：一緒にやりましょう！','lb-invite-title'));
          button(row,'やる',()=>action('accept',item.id),true);
          button(row,'やらない',()=>action('decline',item.id));
        }else if(item.incoming&&item.state==='accepted'){
          line.append(node('div',item.peer+'と一緒に遊ぶ','lb-invite-title'));
          if(saving&&saveId===item.id)line.append(node('div','ゲーム内の保存・終了操作を完了してください。'));
          else button(row,isGame&&gameView?.inWorld!==false?'保存して終了':'保存して終了（保存不要）',()=>finish(item.id),true);
          button(row,'やっぱやらない',()=>{saveId=null;saving=false;action('decline',item.id);});
        }else if(item.state==='ready'){
          line.append(node('div',item.incoming?'参加準備完了':item.peer+'の参加準備ができました！','lb-invite-title'));
          if(item.incoming&&item.room){
            line.append(node('div','参加コード（マルチプレイ → 共有ワールドに参加）'));
            line.append(node('code',item.room));
            if(!isGame)line.append(node('div','ゲームを開いて、このコードで参加してください。'));
          }else line.append(node('div',item.incoming?'相手が共有ワールドを開くと参加コードが表示されます。':'共有ワールドを開くと、参加コードが相手に表示されます。'));
          button(row,'閉じる',()=>action('dismiss',item.id));
        }else if(!item.incoming&&['pending','accepted'].includes(item.state)){
          line.append(node('div',item.peer+(item.state==='accepted'?'が承諾しました。準備中…':'に招待を送りました。'),'lb-invite-title'));
          button(row,'招待を取り消す',()=>action('cancel',item.id));
        }else{
          line.append(node('div',item.peer+'：'+({declined:'今回はやらない',cancelled:'招待終了',expired:'招待の期限切れ'}[item.state]||'招待終了')));
          button(row,'閉じる',()=>action('dismiss',item.id));
        }
        line.append(row);card.append(line);
      }
      if(status)card.append(node('div',status,'lb-invite-message'));
      root.append(card);
    }
  }
  function maybeReady(){
    if(!busy&&saving&&saveId&&gameView?.inWorld===false&&['title','multiplayer'].includes(gameView.onlineMenu?.kind)){
      const id=saveId;saveId=null;saving=false;status='';action('ready',id);
    }
  }
  window.addEventListener('lb-invite-update',({detail:d})=>{
    if(d.failed){
      busy=false;status='招待を確認できません。接続が戻るまでお待ちください。';render();return;
    }
    site=d.site;
    if(Array.isArray(d.peers)){peers=d.peers;me=d.me||'';}
    items=Array.isArray(d.invitations)?d.invitations:[];
    if(d.action){busy=false;status=d.inviteError?errors[d.inviteError]||'操作できませんでした。':'';}
    else if(status.startsWith('招待を確認できません'))status='';
    if(saveId&&!items.some(i=>i.id===saveId&&i.state==='accepted')){saveId=null;saving=false;status='';}
    maybeReady();render();
  });
  window.addEventListener('lb-game-view',({detail})=>{
    gameView=detail;
    // The native screen callback must identify the actual title/server menu.
    // The transient unloaded world state alone is not proof of completed save.
    maybeReady();render();
  });
  window.addEventListener('pagehide',()=>{if(root)root.hidden=true;});
  window.addEventListener('pageshow',()=>{busy=false;signature='';render();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});
  else render();
})();
