// Touch overlay for the published u53 client. No polling or frame loop.
(() => {
  const neutral=[];
  const sectors=[['D'],['D','S'],['S'],['S','A'],['A'],['A','W'],['W'],['W','D']];
  function directions(x,y,radius,distance=Math.hypot(x,y)){
    if(distance<radius*.19) return neutral;
    return sectors[(Math.round(Math.atan2(y,x)*4/Math.PI)+8)%8];
  }
  // Online nearest-neighbor prediction for repeated slot sequences.
  function slotModel(){
    const samples=[];
    let last=null;
    return (point,radius)=>{
      if(!point){last=null;return;}
      const near=(a,b)=>a.mode===b.mode && Math.hypot(a.x-b.x,a.y-b.y)<radius;
      if(last && !near(last,point)){
        samples.unshift([last,point]);
        if(samples.length>64)samples.pop();
      }
      last=point;
      const matches=samples.filter(([a])=>near(a,point)).slice(0,3);
      if(matches.length<2)return;
      const dest=matches[0][1];
      if(matches.slice(1).some(([,b])=>near(b,dest)))return dest;
    };
  }
  if(typeof window==='undefined'){globalThis.stickDirections=directions;globalThis.slotModel=slotModel;return;}
  const override=new URLSearchParams(location.search).get('controls');
  if(override==='off'||(override!=='on' && !navigator.maxTouchPoints && !window.matchMedia?.("(any-pointer: coarse)").matches)) return;

  function mount(){
    const canvas=document.querySelector('#game_frame canvas');
    if(!canvas || document.getElementById('lb-pad')) return;
    const pad=document.createElement('div');
    pad.id='lb-pad';
    pad.lang='ja';
    pad.innerHTML=`<style>
    #lb-pad{--left:max(8px,env(safe-area-inset-left));--bottom:max(10px,env(safe-area-inset-bottom));position:fixed;inset:0;z-index:2147482997;pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;color:white;font:600 13px/1.4 system-ui,sans-serif}
    #lb-pad [hidden]{display:none!important}
    #lb-pad button{color:inherit;font:inherit;background:#10243bee;border:1px solid #527a98;border-radius:13px;min-height:44px;padding:6px 12px;touch-action:manipulation;pointer-events:auto}
    #lb-pad button[aria-pressed=true],#lb-pad button:active{background:#86d6ff;color:#06243e}
    #lb-settings{position:absolute;top:calc(env(safe-area-inset-top,0px) + 7px);left:var(--left)}
    #lb-tools{position:absolute;left:var(--left);bottom:var(--bottom);display:flex;gap:5px;flex-wrap:wrap;max-width:96%}
    #lb-stick{position:absolute;left:max(var(--left),3vw);bottom:max(calc(var(--bottom) + 54px),11vh);width:clamp(110px,21vmin,172px);aspect-ratio:1;display:grid;place-items:center;pointer-events:auto;touch-action:none}
    #lb-extra{position:absolute;right:max(10px,env(safe-area-inset-right));bottom:calc(var(--bottom) + 58px);display:grid;gap:8px}
    #lb-extra button{touch-action:none}
    #lb-stick:before{content:"";position:absolute;width:100%;height:100%;background:#071b3280;border:2px solid #bfeaff88;border-radius:50%}
    #lb-stick:after{content:"";position:absolute;inset:-12% -12% -12% -18%}
    #lb-knob{position:relative;width:42%;aspect-ratio:1;border-radius:50%;background:#81d3ffe6;border:2px solid #e3f6ff;z-index:1;pointer-events:none}
    #lb-slots{position:absolute;inset:0;pointer-events:none}
    #lb-slots.lb-single{touch-action:none;pointer-events:auto}
    #lb-actions{position:absolute;display:flex;gap:4px;align-items:center;justify-content:center;flex-wrap:wrap;bottom:var(--bottom);left:50%;transform:translateX(-50%);width:max-content;max-width:98%}
    #lb-actions small{font-size:12px;padding:5px 9px;background:#091932db;border-radius:8px}
    #lb-predict{position:absolute;pointer-events:none;transform:translate(-50%,-50%);width:28px;height:28px;border:2px dashed #6dffbe;border-radius:6px;box-shadow:0 0 0 1px #123}
    #lb-hit{position:absolute;top:0;left:0;pointer-events:none;transform:translate(-50%,-50%);width:30px;height:30px;border:2px solid #75caff;border-radius:7px;box-shadow:0 0 0 1px #05142a}
    @media(max-height:490px),(max-width:700px){#lb-actions small{display:none}#lb-pad button{padding:5px 8px;font-size:12px}#lb-tools{flex-direction:column}#lb-stick{bottom:calc(var(--bottom) + 151px)}}
    @media(max-height:430px){#lb-tools{flex-direction:row}#lb-stick{bottom:calc(var(--bottom) + 52px);width:96px}}
    </style>
    <button type="button" id="lb-settings" title="一時停止メニューを開く">⚙ 設定</button>
    <div id="lb-stick" aria-label="移動スティック"><div id="lb-knob"></div></div>
    <div id="lb-extra"><button id="lb-jump">ジャンプ</button><button id="lb-sneak">しゃがむ</button></div>
    <div id="lb-tools"><button id="lb-move" aria-pressed="true">スティック</button><button id="lb-bag">持ち物</button><button id="lb-craft">配置補助</button></div>
    <div id="lb-slots" hidden><div id="lb-predict" hidden></div><div id="lb-hit" hidden></div></div>
    <div id="lb-actions" hidden><small>緑枠は移動先の予測</small><button id="lb-ai" aria-pressed="true">AI</button><button id="lb-all" aria-pressed="true">まとめて</button><button id="lb-one" aria-pressed="false">1個ずつ</button><button id="lb-return">補助を閉じる</button></div>`;
    const el=id=>pad.querySelector('#lb-'+id);
    const stick=el('stick'),knob=el('knob'),slots=el('slots'),hit=el('hit');
    let model=slotModel(),assist=true;
    const hint=el('predict');
    function resetHint(){model(null);hint.hidden=true;}
    el('ai').onclick=()=>{
      assist=!assist;
      el('ai').setAttribute('aria-pressed',String(assist));
      model=slotModel();resetHint();
    };
    window.addEventListener('resize',()=>{model=slotModel();resetHint();});
    const held=new Set();
    let finger=null,rect,one=false,fromBag=false,tap=null,flash;
    function key(letter,down){
      const n=letter==='Escape'?27:letter==='Space'?32:letter==='ShiftLeft'?16:letter.charCodeAt(0);
      const code=n===27||n===16||n===32?letter:'Key'+letter;
      const e=new KeyboardEvent(down?'keydown':'keyup',{code,key:n===27?code:n===16?'Shift':n===32?' ':letter.toLowerCase(),location:n===16?1:0,keyCode:n,which:n,bubbles:true,cancelable:true});
      for(const k of ['keyCode','which']) if(e[k]!==n) Object.defineProperty(e,k,{value:n});
      window.dispatchEvent(e);
    }
    function pressInventory(){key('E',true);key('E',false);}
    function setKeys(next){
      for(const k of held) if(!next.includes(k)){held.delete(k);key(k,false);}
      for(const k of next) if(!held.has(k)){held.add(k);key(k,true);}
    }
    const buttons=new Map();
    for(const [id,code] of [['jump','Space'],['sneak','ShiftLeft']]){
      const button=el(id);
      button.onpointerdown=e=>{
        e.preventDefault();
        if(buttons.has(code))return;
        button.setPointerCapture(e.pointerId);
        buttons.set(code,e.pointerId);key(code,true);
      };
      button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{
        if(buttons.get(code)===e.pointerId){buttons.delete(code);key(code,false);}
      };
    }
    function release(){
      for(const code of buttons.keys())key(code,false);
      buttons.clear();
      stopStick();
    }
    let frame=null,dx=0,dy=0,lastDirection=neutral;
    function paintKnob(){
      frame=null;
      knob.style.transform='translate('+dx+'px,'+dy+'px)';
    }
    function stopStick(){
      if(frame!==null)cancelAnimationFrame(frame);
      frame=null;
      lastDirection=neutral;
      finger=null;tap=null;
      setKeys(neutral);
      if(dx || dy || knob.style.transform)knob.style.transform='';
      dx=dy=0;
    }
    function steer(e){
      if(e.pointerId!==finger) return;
      const x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2;
      const r=rect.width*.32,distance=Math.hypot(x,y),scale=Math.min(1,r/(distance||1));
      const nx=Math.round(x*scale),ny=Math.round(y*scale);
      if(nx!==dx || ny!==dy){
        dx=nx;dy=ny;
        if(frame===null)frame=requestAnimationFrame(paintKnob);
      }
      const next=directions(x,y,r,distance);
      if(next!==lastDirection){
        lastDirection=next;
        setKeys(next);
      }
    }
    stick.onpointerdown=e=>{
      if(finger!==null)return;
      e.preventDefault();
      rect=stick.getBoundingClientRect();
      stick.setPointerCapture(e.pointerId);
      finger=e.pointerId;steer(e);
    };
    stick.onpointermove=steer;
    stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=e=>{
      if(e.pointerId===finger)stopStick();
    };
    for(const type of ['blur','pagehide','resize']) window.addEventListener(type,release);
    document.addEventListener('visibilitychange',release);
    el('move').onclick=()=>{
      release();
      const enabled=stick.hidden;
      stick.hidden=el('extra').hidden=!enabled;
      el('move').setAttribute('aria-pressed',String(enabled));
    };
    function single(v){
      resetHint();one=v;
      slots.classList.toggle('lb-single',v);
      el('all').setAttribute('aria-pressed',String(!v));
      el('one').setAttribute('aria-pressed',String(v));
    }
    function items(active,bag=false){
      release();
      single(false);
      fromBag=bag;
      canvas.classList.toggle('lb-crafting',active);
      clearTimeout(flash);
      hit.hidden=true;
      slots.hidden=el('actions').hidden=!active;
      el('settings').hidden=el('tools').hidden=active;
      stick.hidden=el("extra").hidden=active||el('move').getAttribute('aria-pressed')!=='true';
      el('return').textContent=bag?'閉じる':'補助を閉じる';
    }
    el('settings').onclick=()=>{
      release();
      el('settings').blur();
      key('Escape',true);
      key('Escape',false);
    };
    el('bag').onclick=()=>{items(true,true);pressInventory();};
    el('craft').onclick=()=>items(true);
    el('return').onclick=()=>{if(fromBag)pressInventory();items(false);};
    el('all').onclick=()=>single(false);
    el('one').onclick=()=>single(true);
    window.addEventListener('keydown',e=>{
      if(!e.isTrusted || e.repeat || e.altKey || e.ctrlKey || e.metaKey ||
         e.target?.closest?.('input,textarea,select,[contenteditable=true]'))return;
      if(!slots.hidden && (e.code==='Escape'||e.code==='KeyE'))items(false);
      else if(e.code==='KeyE' && !e.defaultPrevented)items(true,true);
    },true);
    function predict(x,y){
      hint.hidden=true;
      if(assist){
        const radius=Math.min(14,7/(window.devicePixelRatio||1));
        const next=model({x,y,mode:Number(fromBag)*2+Number(one)},radius);
        if(next){
          hint.style.left=next.x+'px';hint.style.top=next.y+'px';hint.hidden=false;
        }
      }
    }
    // Native input owns normal taps and drags. Prediction only observes
    // releases; never replay a normal click or prevent a canvas gesture.
    canvas.addEventListener('pointerup',e=>{
      if(!slots.hidden && !one)predict(e.clientX,e.clientY);
    },{passive:true});
    // Only explicit single-item placement translates a tap into right-click.
    slots.onpointerdown=e=>{
      if(tap)return;
      e.preventDefault();
      slots.setPointerCapture(e.pointerId);
      tap={id:e.pointerId,x:e.clientX,y:e.clientY};
      clearTimeout(flash);
      hit.style.transform='translate('+tap.x+'px,'+tap.y+'px) translate(-50%,-50%)';
      hit.hidden=false;
    };
    slots.onpointercancel=slots.onlostpointercapture=e=>{if(tap?.id===e.pointerId){tap=null;hit.hidden=true;}};
    slots.onpointerup=e=>{
      if(tap?.id!==e.pointerId)return;
      const {x,y}=tap;tap=null;hit.hidden=true;
      if(Math.hypot(e.clientX-x,e.clientY-y)>13)return;
      const box=canvas.getBoundingClientRect();
      if(x<box.left||y<box.top||x>=box.right||y>=box.bottom)return;
      predict(x,y);
      const button=one?2:0;
      for(const type of ['mousemove','mousedown','mouseup']){
        canvas.dispatchEvent(new MouseEvent(type,{clientX:x,clientY:y,button:type==='mousemove'?0:button,
          buttons:type==='mousedown'?(one?2:1):0,bubbles:true,cancelable:true,view:window}));
      }
      hit.hidden=false;
      flash=setTimeout(()=>hit.hidden=true,140);
    };
    for(const type of ['mousedown','mouseup','touchstart','touchmove','touchend','click','contextmenu']){
      pad.addEventListener(type,e=>{e.stopPropagation();if(type==='contextmenu')e.preventDefault();});
    }
    document.body.appendChild(pad);
    window.removeEventListener('pointerdown',onCanvas,true);
    window.removeEventListener('touchstart',onCanvas,true);
  }
  function onCanvas(e){if(e.target.matches?.('#game_frame canvas'))mount();}
  for(const type of ['pointerdown','touchstart'])window.addEventListener(type,onCanvas,{capture:true,passive:true});
  window.addEventListener('lb-menu-ready',mount,{once:true});
})();
