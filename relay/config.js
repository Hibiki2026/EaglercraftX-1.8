// Only the dedicated multiplayer site serves the client under /play/.
if (/^https?:$/.test(location.protocol) && /^\/play\/(index\.html)?$/.test(location.pathname)) {
  var relayURL = (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/relay/";
  window.eaglercraftXOptsHints.relays = [
    {addr: relayURL, comment: "Hibiki Relay", primary: true}
  ];
  window.eaglercraftXOptsHints.lang = "ja_JP";
  window.eaglercraftXOptsHints.checkRelaysForUpdates = false;
}

// Keep input and canvas coordinates on the same scale. Only auto tablets can
// change resolution, after sustained frame-rate evidence and between touches.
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
  // Large touch screens (including iPadOS desktop-mode Safari) otherwise
  // render nearly a million pixels per frame even after the Retina cap.
  // Start at the previous safe cap; recover sharper rendering when the GPU allows it.
  const largeTouch=typeof navigator!=='undefined' && navigator.maxTouchPoints>1 && short>=600;
  const tablet=Math.max(floor,0.65,Math.min(0.85,Math.sqrt(380000/Math.max(1,innerWidth*innerHeight))));
  const ratio=Math.min(native,quality==='low'?low:quality==='sharp'?Math.max(1,floor):
    largeTouch?tablet:Math.max(1,floor));
  if(ratio<native){
    try {
      if(largeTouch && !quality && ratio<Math.min(1,native)){
        let current=ratio,inPlay=false,touches=0;
        Object.defineProperty(window,'devicePixelRatio',{configurable:true,get:()=>current});
        const sample=tabletResolutionPacer(ratio,Math.min(1,native),value=>{current=value;});
        window.__lbSampleResolution=(now,visible)=>sample(now,visible&&inPlay,touches===0);
        window.addEventListener?.('lb-game-view',({detail})=>{inPlay=detail?.view==='play'&&detail.inWorld;});
        for(const type of ['touchstart','touchend','touchcancel'])
          window.addEventListener?.(type,e=>{touches=e.touches.length;},{capture:true,passive:true});
      }else Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:ratio});
    } catch {} // Browser-managed resolution.
  }
})();

// Hysteresis avoids resizing the engine framebuffer repeatedly. Never go below
// the old tablet cap: a CPU/terrain stall should not make the HUD unreadable.
// A failed higher-resolution trial requires 30s before another attempt.
function tabletResolutionPacer(initial,max,publish){
  let ratio=initial,last=null,average=1000/60,good=0,bad=0,lastChange=-Infinity,retryAt=-Infinity;
  return (now,active=true,canResize=true)=>{
    if(!active || !Number.isFinite(now) || (last!==null && now-last>250)){
      last=null; average=1000/60; good=bad=0; return;
    }
    if(last===null){last=now;return;}
    const elapsed=now-last;
    if(elapsed<5)return;
    last=now;
    average+=(elapsed-average)*0.09;
    good=average<=19.3?good+elapsed:0;
    bad=average>=29?bad+elapsed:0;
    if(!canResize || now-lastChange<6000)return;
    let next=ratio;
    if(bad>=3000 && ratio>initial){
      next=Math.max(initial,ratio-0.10);
      retryAt=now+30000;
    }else if(good>=9000 && now>=retryAt && ratio<max){
      next=Math.min(max,ratio+0.08);
    }
    if(next!==ratio){
      ratio=next; lastChange=now; good=bad=0; publish(ratio);
    }
  };
}

// Measure the actual presentation cadence, not a second animation loop.
// A single large mesh is always allowed to finish. Only the budget for
// subsequent whole mesh tasks is adjusted; simulation and packet order stay intact.
function terrainFramePacer(publish){
  let last=null,average=1000/60,samples=0,budget=5;
  publish(budget);
  return (now,visible=true)=>{
    if(!visible || !Number.isFinite(now) || (last!==null && now-last>250)){
      last=visible&&Number.isFinite(now)?now:null;
      average=1000/60; samples=0; budget=5; publish(budget);
      return;
    }
    if(last===null){last=now;return;}
    const elapsed=now-last;
    // Ignore duplicate presents within the same physical frame.
    if(elapsed<5)return;
    last=now;
    average+=(elapsed-average)*0.16;
    if(++samples%8!==0)return;
    const target=average>30?3.5:average>22?5:average>18.5?6:8;
    // Recover gradually to avoid alternating between FPS and chunk stalls.
    const next=target<budget?target:Math.min(target,budget+0.75);
    if(next!==budget){budget=next;publish(budget);}
  };
}

function trackWorldFrames(gl){
  if(!gl?.blitFramebuffer)return;
  // u53 presents its RGBA8 + DEPTH_COMPONENT32F buffer with a full
  // color-only blit. Let tile GPUs skip storing the expired depth plane.
  // Other passes (including shader depth copies) still need their depth.
  const depth=[gl.DEPTH_ATTACHMENT];
  const discard=typeof gl.invalidateFramebuffer==='function' && gl.canvas;
  const pace=new URLSearchParams(location.search).get('quality')==='native'?null:
    terrainFramePacer(ms=>{window.__lbTerrainBudgetMs=ms;});
  const blit=gl.blitFramebuffer;
  gl.blitFramebuffer=function(){
    const present=gl.canvas && arguments[8]===16384 && arguments[9]===9728 &&
       arguments[0]===0 && arguments[1]===0 &&
       arguments[4]===0 && arguments[5]===0 &&
       arguments[6]===gl.canvas.width && arguments[7]===gl.canvas.height &&
       arguments[2]===arguments[6] && arguments[3]===arguments[7];
    if(present){
      if(discard)gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER,depth);
      if(pace && typeof performance!=='undefined'){
        const now=performance.now(),visible=typeof document==='undefined'||!document.hidden;
        pace(now,visible);
        window.__lbSampleResolution?.(now,visible);
      }
    }
    return blit.apply(this,arguments);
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
      const quality=new URLSearchParams(location.search).get('quality');
      // The engine presents its own framebuffer; don't allocate a redundant
      // multisampled default framebuffer on memory-constrained touch devices.
      const lightweight=typeof navigator!=='undefined' && navigator.maxTouchPoints>1 &&
        quality!=='native' && quality!=='sharp';
      const gl=original.call(this,type,{...attributes,desynchronized:false,...(lightweight?{antialias:false}:{})},...rest);
      if(gl && proto.getContext===synchronized) proto.getContext=original;
      trackWorldFrames(gl);
      return gl;
    }
    return original.apply(this,arguments);
  }
  proto.getContext=synchronized;
})();
