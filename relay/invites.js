// A small, persistent, touch-friendly inbox. Network traffic shares online.js's
// existing heartbeat; only an explicit button press makes an extra request.
(() => {
  if(!/^(?:\/(?:index\.html)?|\/play\/(?:index\.html)?)$/.test(location.pathname))return;
  const isGame=location.pathname.startsWith('/play/');
  const errors={offline:'相手は現在オフラインです。',already:'すでに招待しています。少し待ってください。',busy:'招待が混み合っています。少し待ってください。',unavailable:'この招待は終了しました。'};
  let root,open=false,site=0,peers=[],me='',items=[],status='',busy=false;
  let gameView=null,intent=null,phase='',signature='';
  // Only an explicitly accepted, confirmed invitation may auto-join. The
  // token is session-scoped, not a room code or a public URL parameter.
  try{const saved=sessionStorage.getItem('hibiki.invite.intent');if(/^[a-f0-9]{32}$/.test(saved||'')){intent=saved;phase='restoring';}}catch{}
  function remember(id){try{sessionStorage.setItem('hibiki.invite.intent',id);return true;}catch{return false;}}
  function forget(){intent=null;phase='';try{sessionStorage.removeItem('hibiki.invite.intent');}catch{}}
  const send=(detail)=>window.dispatchEvent(new CustomEvent('lb-invite-request',{detail}));
  function action(kind,id){
    if(busy)return;
    status='';busy=true;send({action:kind,target:id});render();
  }
  function finish(id){
    if(busy||['saving','joining','connecting'].includes(phase))return;
    intent=id;phase='waiting-host';status='';
    advance();render();
  }
  function advance(){
    if(!intent||busy)return;
    const item=items.find(i=>i.id===intent&&i.incoming);
    if(!item)return; // the first heartbeat may not yet have arrived
    if(!['accepted','ready'].includes(item.state)){forget();status='';return;}
    if(item.state==='accepted'){
      if(phase==='restoring'){forget();return;}
      if(phase==='waiting-host'){
        if(item.hostReady!==true){status='相手が共有ワールドを開くまで待機中。まだ今のワールドは終了しません。';return;}
        if(!isGame){phase='saved';}
        else if(!gameView?.nativeInvite){status='ゲームの読み込みが完了するまで待機中…';return;}
        else if(gameView.inWorld){
          const id=intent;phase='saving';status='ワールドを保存して終了しています…';
          const started=gameView.nativeInvite.save(ok=>{
            if(intent!==id)return;
            if(!ok){phase='failed';status='保存・終了を確認できませんでした。ワールドは強制終了していません。';}
            else{phase='saved';status='保存完了。相手のワールドを確認しています…';advance();}
            render();
          });
          if(!started){phase='failed';status='今の画面から保存を開始できません。ゲーム画面に戻って再試行してください。';}
          return;
        }else if(gameView.nativeInvite.canJoin){phase='saved';}
        else{status='ゲームの終了処理を待っています…';return;}
      }
      if(phase==='saved'&&(!isGame||gameView?.nativeInvite?.canJoin)){
        phase='ready-request';action('ready',item.id);
      }
      return;
    }
    // Ready is returned by the server only after the save step. Never join
    // a different invitation or a newly opened local world automatically.
    if(phase==='connecting'){
      if(gameView?.inWorld){const id=intent;forget();status='参加しました！';action('dismiss',id);}
      else if(gameView?.nativeInvite?.canJoin||gameView?.nativeInvite?.joinFailed){phase='failed';status='接続できませんでした。再参加できます。';}
      return;
    }
    if(['saving','joining','failed'].includes(phase))return;
    if(!item.room){status='相手の共有ワールドが開くまで待機中…';return;}
    if(!isGame){
      if(phase==='navigating')return;
      if(!remember(item.id)){phase='failed';status='ゲームを開いて参加コードで接続してください。';return;}
      phase='navigating';location.assign('/play/');return;
    }
    if(!gameView?.nativeInvite?.canJoin){
      status=gameView?.inWorld?'別のワールドをプレイ中です。自動接続は停止しました。':gameView?.nativeInvite?.joinFailed?'ゲーム内の戻るボタンでメニューに戻ると再接続します。':'ゲームの読み込みが完了するまで待機中…';
      if(gameView?.inWorld)phase='failed';
      return;
    }
    const id=intent;phase='joining';status='相手のワールドに接続しています…';
    const started=gameView.nativeInvite.join(item.room,ok=>{
      if(intent!==id)return;
      if(!ok){phase='failed';status='接続に失敗しました。再参加できます。';}
      else if(gameView?.inWorld){forget();action('dismiss',id);}
      else{phase='connecting';status='相手のワールドに接続しています…';}
      render();
    });
    if(!started){phase='failed';status='自動接続を開始できませんでした。';}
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
    const next=JSON.stringify([open,site,open?peers:[],me,items,status,busy,intent,phase,gameView?.inWorld,gameView?.view,gameView?.onlineMenu?.kind]);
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
          if(intent===item.id&&!['failed',''].includes(phase))line.append(node('div',phase==='saving'?'保存して終了しています…':phase==='waiting-host'?'共有ワールドが開くまで待機中…':'参加準備中…'));
          else button(row,isGame&&gameView?.inWorld!==false?'保存して終了':'保存して終了（保存不要）',()=>finish(item.id),true);
          button(row,'やっぱやらない',()=>{if(intent===item.id)forget();action('decline',item.id);});
        }else if(item.state==='ready'){
          line.append(node('div',item.incoming?'参加準備完了':item.peer+'の参加準備ができました！','lb-invite-title'));
          if(item.incoming&&item.room){
            if(intent===item.id&&['joining','connecting','navigating'].includes(phase))line.append(node('div','自動接続中…'));
            else if(phase==='failed'||intent!==item.id){
              button(row,'再参加',()=>{intent=item.id;phase='saved';advance();render();},true);
              line.append(node('code',item.room));
            }
          }else line.append(node('div',item.incoming?'相手が共有ワールドを開くと参加コードが表示されます。':'共有ワールドを開くと、参加コードが相手に表示されます。'));
          button(row,'閉じる',()=>{if(intent===item.id)forget();action('dismiss',item.id);});
        }else if(!item.incoming&&['pending','accepted'].includes(item.state)){
          line.append(node('div',item.peer+(item.state==='accepted'?'が承諾しました。共有ワールドを開いて待ちましょう。':'に招待を送りました。'),'lb-invite-title'));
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
  window.addEventListener('lb-invite-update',({detail:d})=>{
    if(d.failed){
      busy=false;if(phase==='ready-request')phase='failed';status='招待を確認できません。接続が戻るまでお待ちください。';render();return;
    }
    site=d.site;
    if(Array.isArray(d.peers)){peers=d.peers;me=d.me||'';}
    items=Array.isArray(d.invitations)?d.invitations:[];
    if(d.action){busy=false;status=d.inviteError?errors[d.inviteError]||'操作できませんでした。':'';if(d.action==='ready'&&d.inviteError)phase='failed';}
    else if(status.startsWith('招待を確認できません'))status='';
    if(intent&&!items.some(i=>i.id===intent&&i.incoming)){forget();status='';}
    advance();render();
  });
  window.addEventListener('lb-game-view',({detail})=>{
    gameView=detail;
    advance();render();
  });
  window.addEventListener('pagehide',()=>{if(root)root.hidden=true;});
  window.addEventListener('pageshow',()=>{busy=false;signature='';render();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});
  else render();
})();
