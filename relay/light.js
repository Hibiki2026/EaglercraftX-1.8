// Lift world lighting before shading. CSS is a fallback for other renderers.
(() => {
  if (!/^\/play\/(?:index\.html)?$/.test(location.pathname)) return;
  const key='hibiki.fullLight';
  let enabled=false;
  try { enabled=localStorage.getItem(key)==='1'; } catch {}
  // u53 uploads the 16 torch levels x 16 sky levels as opaque RGBA.
  // Check the gradient too: animated tiles can have the same dimensions.
  function lightGrid(data){
    if(!(data instanceof Uint8Array) || data.length!==1024 || data[0]>150 ||
       data[60]<200 || data[1020]<210 || data[962]<=data[2])return false;
    for(let row=0;row<1024;row+=64){
      for(let i=row;i<row+64;i+=4){
        if(data[i+3]!==255 || (i>row && data[i]<data[i-4]))return false;
      }
    }
    return true;
  }
  const bright=new Uint8Array(1024).fill(255);
  let mapped=false;
  // Keep a visible lift even when a candidate grid was detected. A matching
  // upload alone cannot prove that the active world shader uses that texture.
  function showLight(){
    document.body.classList.toggle('lb-lit',enabled);
    document.body.classList.toggle('lb-grid',enabled && mapped);
  }
  const restore=[];
  function intercept(proto){
    if(!proto?.texSubImage2D)return;
    const upload=proto.texSubImage2D;
    const wrapped=function(target,level,x,y,w,h,format,type,data){
      if(enabled && w===16 && h===16 && level===0 && x===0 && y===0 &&
         target===3553 && format===6408 && type===5121 && arguments.length===9 &&
         lightGrid(data) && this.canvas.closest?.('#game_frame')){
        if(!mapped){
          mapped=true;
          showLight();
        }
        return upload.call(this,target,level,x,y,w,h,format,type,bright);
      }
      return upload.apply(this,arguments);
    };
    proto.texSubImage2D=wrapped;
    restore.push(()=>{if(proto.texSubImage2D===wrapped)proto.texSubImage2D=upload;});
  }
  function syncUploads(){
    while(restore.length)restore.pop()();
    if(!enabled)return;
    intercept(window.WebGL2RenderingContext?.prototype);
    intercept(window.WebGLRenderingContext?.prototype);
  }
  syncUploads();
  const style=document.createElement('style');
  style.textContent=`
  #lb-sun{position:fixed;z-index:2147482998;left:max(7px,env(safe-area-inset-left));top:calc(env(safe-area-inset-top,0px) + clamp(56px,15vh,112px));border:1px solid #557899;background:#10243bea;color:#bce5ff;width:42px;height:42px;border-radius:14px;display:grid;place-items:center;touch-action:manipulation;padding:0}
  #lb-sun[hidden]{display:none!important}
  #lb-sun[aria-pressed=true]{background:#85d5ff;color:#06233a;border-color:#d1f1ff}
  #lb-sun:focus-visible{outline:2px solid white}
  #lb-sun span{position:absolute;left:48px;white-space:nowrap;color:#fff;background:#0a1a30ed;border-radius:8px;padding:7px 11px;font:13px system-ui;pointer-events:none}
  body.lb-lit canvas:not(.lb-crafting){
    --lift:brightness(4) contrast(.84);
    -webkit-filter:var(--lift)!important;filter:var(--lift)!important;
  }
  body.lb-lit.lb-grid canvas:not(.lb-crafting){--lift:brightness(1.22) contrast(.94)}
  `;
  document.head.append(style);
  let playing=false;
  window.addEventListener('lb-game-view',({detail})=>{
    playing=detail.view==='play';
    const button=document.getElementById('lb-sun');
    if(button)button.hidden=!playing;
    else if(playing)setup();
  });
  function setup(){
    if(document.getElementById('lb-sun'))return;
    const button=document.createElement('button');
    button.id='lb-sun';
    button.hidden=!playing;
    button.type='button';
    button.title='フルライト (Alt + L)';
    button.setAttribute('aria-label','フルライト');
    button.innerHTML=`<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
      <circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4"/></svg><span hidden role="status"></span>`;
    const note=button.querySelector('span');
    let timer;
    function apply(){
      showLight();
      button.setAttribute('aria-pressed',String(enabled));
    }
    function toggle(){
      enabled=!enabled; mapped=false;syncUploads();
      apply();
      try {localStorage.setItem(key,enabled?'1':'0');} catch {}
      note.textContent='フルライト '+(enabled?'オン':'オフ');
      note.hidden=false;
      clearTimeout(timer);
      timer=setTimeout(()=>note.hidden=true,1300);
      button.blur();
    }
    for(const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','click','keydown','keyup'])
      button.addEventListener(type,e=>e.stopPropagation());
    button.onclick=toggle;
    window.addEventListener('keydown',e=>{
      if(e.altKey && e.code==='KeyL' && !e.repeat){
        e.preventDefault(); e.stopImmediatePropagation(); toggle();
      }
    },true);
    document.body.append(button);
    apply();
  }
  function firstInput(e){
    if(e.target.matches?.('#game_frame canvas')){
      setup();
      window.removeEventListener('pointerdown',firstInput,true);
    }
  }
  window.addEventListener('pointerdown',firstInput,true);
  window.addEventListener('lb-menu-ready',setup,{once:true});
})();
