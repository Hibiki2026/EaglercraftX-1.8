// Only the dedicated multiplayer site serves the client under /play/.
if (/^https?:$/.test(location.protocol) && /^\/play\/(index\.html)?$/.test(location.pathname)) {
  var relayURL = (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/relay/";
  window.eaglercraftXOptsHints.relays = [
    {addr: relayURL, comment: "Hibiki Relay", primary: true}
  ];
  window.eaglercraftXOptsHints.lang = "ja_JP";
  window.eaglercraftXOptsHints.checkRelaysForUpdates = false;
}

// Match the game's drawing buffer and pointer conversion on Retina screens.
// Keep enough pixels for the menu on narrow phones. ?quality=native opts out.
(() => {
  if(!(window.devicePixelRatio>1) || new URLSearchParams(location.search).get('quality')==='native') return;
  const native=window.devicePixelRatio;
  const short=Math.max(1,Math.min(innerWidth,innerHeight));
  const ratio=Math.min(native,Math.max(1,480/short));
  if(ratio<native){
    try { Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:ratio}); }
    catch {} // Use the native resolution when this property is read-only.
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
