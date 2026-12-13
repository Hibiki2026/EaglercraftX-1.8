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

function trackWorldFrames(gl){
  if(!gl?.blitFramebuffer)return;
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
      const gl=original.call(this,type,{...attributes,desynchronized:false},...rest);
      if(gl && proto.getContext===synchronized) proto.getContext=original;
      trackWorldFrames(gl);
      return gl;
    }
    return original.apply(this,arguments);
  }
  proto.getContext=synchronized;
})();
