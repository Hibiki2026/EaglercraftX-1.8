// Only the dedicated multiplayer site serves the client under /play/.
if (/^https?:$/.test(location.protocol) && /^\/play\/(index\.html)?$/.test(location.pathname)) {
  var relayURL = (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/relay/";
  window.eaglercraftXOptsHints.relays = [
    {addr: relayURL, comment: "Hibiki Relay", primary: true}
  ];
  window.eaglercraftXOptsHints.lang = "ja_JP";
  window.eaglercraftXOptsHints.checkRelaysForUpdates = false;
}

// Keep input and canvas coordinates on the same scale. No per-frame resizing.
(() => {
  const native=window.devicePixelRatio;
  if (!native) return;
  const quality=new URLSearchParams(location.search).get('quality');
  if(quality==='native') return;
  const short=Math.max(1,Math.min(innerWidth,innerHeight));
  const floor=Math.min(native,480/short);
  const budget=320000;
  const scale=Math.sqrt(budget/Math.max(1,innerWidth*innerHeight));
  // The HUD shares the world framebuffer. Sub-CSS resolution distorts
  // bitmap glyphs when the client upscales with nearest-neighbor sampling.
  const low=Math.max(floor,Math.min(0.6,scale));
  const ratio=Math.min(native,quality==='low'?low:Math.max(1,floor));
  if(ratio<native){
    try { Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:ratio}); }
    catch {} // Browser-managed resolution.
  }
})();

// Sample completed game frames, not browser refreshes. The client reads DPR
// again before sizing its framebuffer and mapping input each frame.
function trackWorldFrames(gl){
  if(!gl?.blitFramebuffer)return;
  const quality=new URLSearchParams(location.search).get('quality');
  const adaptive=quality!=='native' && quality!=='low';
  const base=window.devicePixelRatio;
  const held=new Set();
  let last=0,elapsed=0,count=0,slow=0,stable=0,active=false,until=0;
  function reset(){
    last=elapsed=count=slow=stable=0;
  }
  function scale(value){
    if(window.devicePixelRatio===value)return;
    try{Object.defineProperty(window,'devicePixelRatio',{configurable:true,value});}
    catch{return;}
    reset();
    until=performance.now()+2000;
  }
  function menu(){
    held.clear();
    active=false;
    reset();
    scale(base);
  }
  window.addEventListener('keydown',e=>{
    if(e.code==='Escape'||e.code==='KeyE'){menu();return;}
    if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){
      held.add(e.code);
      active=true;
    }
  },true);
  window.addEventListener('keyup',e=>held.delete(e.code),true);
  window.addEventListener('blur',menu);
  window.addEventListener('resize',menu);
  window.addEventListener('click',e=>{
    if(e.target.id==='lb-craft'||e.target.id==='lb-bag')menu();
  },true);
  function sample(){
    if(!active || document.hidden)return;
    const now=performance.now();
    if(now<until)return;
    const dt=now-last;
    if(!last || dt>1000){reset();last=now;return;}
    last=now;
    elapsed+=dt;
    count++;
    if(dt>40)slow++;
    if(elapsed<750)return;
    const average=elapsed/count;
    const current=window.devicePixelRatio;
    const short=Math.max(1,Math.min(innerWidth,innerHeight));
    const floor=Math.min(base,Math.max(0.625,(short<600?360:480)/short));
    if(average>36 || slow>=count/3){
      stable=0;
      if(held.size && current>floor)scale(Math.max(floor,current>1?1:current>0.8?0.8:floor));
    }else if(average<22 && slow<=1){
      stable+=elapsed;
      if(stable>=10000 && current<base)scale(Math.min(base,current<0.8?0.8:base));
    }else stable=0;
    elapsed=count=slow=0;
  }
  // u53 presents its RGBA8 + DEPTH_COMPONENT32F buffer with a full
  // color-only blit. Let tile GPUs skip storing the expired depth plane.
  // Other passes (including shader depth copies) still need their depth.
  const depth=[gl.DEPTH_ATTACHMENT];
  const discard=typeof gl.invalidateFramebuffer==='function' && gl.canvas;
  const blit=gl.blitFramebuffer;
  gl.blitFramebuffer=function(){
    const present=arguments[8]===16384 && arguments[9]===9728;
    if(present && discard && arguments[0]===0 && arguments[1]===0 &&
       arguments[4]===0 && arguments[5]===0 &&
       arguments[6]===gl.canvas.width && arguments[7]===gl.canvas.height &&
       arguments[2]===arguments[6] && arguments[3]===arguments[7]){
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER,depth);
    }
    const result=blit.apply(this,arguments);
    if(present && adaptive)sample();
    return result;
  };
}

// Use the browser compositor for complete frames instead of scan-out mid-draw.
(() => {
  const opts=window.eaglercraftXOptsHints;
  if (!opts || !/^\/play\/(?:index\.html)?$/.test(location.pathname)) return;
  opts.finishOnSwap=false;
  const proto=window.HTMLCanvasElement?.prototype;
  if(!proto) return;
  const original=proto.getContext;
  function synchronized(type,attributes,...rest) {
    if (/^(?:webgl2?|experimental-webgl)$/.test(type) &&
        attributes?.desynchronized===true && attributes.powerPreference==='high-performance') {
      const gl=original.call(this,type,{...attributes,desynchronized:false},...rest);
      if(gl && proto.getContext===synchronized) proto.getContext=original;
      trackWorldFrames(gl);
      return gl;
    }
    return original.apply(this,arguments);
  }
  proto.getContext=synchronized;
})();
