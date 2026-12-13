// A display-only curve: preserve black and white, lift shadow detail.
(() => {
  if (!/^\/play\/(?:index\.html)?$/.test(location.pathname)) return;
  const key='hibiki.fullLight';
  let enabled=false;
  try { enabled=localStorage.getItem(key)==='1'; } catch {}
  const style=document.createElement('style');
  style.textContent=`
  #lb-sun{position:fixed;z-index:2147482998;left:max(7px,env(safe-area-inset-left));top:calc(env(safe-area-inset-top,0px) + clamp(56px,15vh,112px));border:1px solid #557899;background:#10243bea;color:#bce5ff;width:42px;height:42px;border-radius:14px;display:grid;place-items:center;touch-action:manipulation;padding:0}
  #lb-sun[aria-pressed=true]{background:#85d5ff;color:#06233a;border-color:#d1f1ff}
  #lb-sun:focus-visible{outline:2px solid white}
  #lb-sun span{position:absolute;left:48px;white-space:nowrap;color:#fff;background:#0a1a30ed;border-radius:8px;padding:7px 11px;font:13px system-ui;pointer-events:none}
  #game_frame.lb-lit canvas:not(.lb-crafting){filter:url("#lb-shadows")}
  `;
  document.head.append(style);
  function setup(){
    const button=document.createElement('button');
    button.id='lb-sun';
    button.type='button';
    button.title='フルライト (Alt + L)';
    button.setAttribute('aria-label','フルライト');
    button.innerHTML=`<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
      <defs><filter id="lb-shadows" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feComponentTransfer>
      <feFuncR type="gamma" amplitude="1" exponent=".40" offset="0"/>
      <feFuncG type="gamma" amplitude="1" exponent=".40" offset="0"/>
      <feFuncB type="gamma" amplitude="1" exponent=".40" offset="0"/>
      </feComponentTransfer></filter></defs>
      <circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4"/></svg><span hidden role="status"></span>`;
    const note=button.querySelector('span');
    let timer;
    function apply(){
      document.body.classList.toggle('lb-lit',enabled);
      button.setAttribute('aria-pressed',String(enabled));
    }
    function toggle(){
      enabled=!enabled;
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
  window.addEventListener('lb-menu-ready',setup,{once:true});
})();
