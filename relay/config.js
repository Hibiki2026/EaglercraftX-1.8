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
      return gl;
    }
    return original.apply(this,arguments);
  }
  proto.getContext=synchronized;
})();
