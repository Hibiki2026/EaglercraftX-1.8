// Hide only the built-in touch HUD using the game's own opacity option.
// The signed engine, worlds (IndexedDB), relay config and other options stay intact.
// Run once per touch-capable browser; ?touch=1 restores visibility explicitly.
(() => {
  'use strict';
  function adjust(raw,codec,value){
    let text='';
    if(raw!==null){
      if(typeof raw!=='string'||raw.length>131072)return null;
      const compressed=codec.decode(raw);
      if(compressed.length<18||compressed[0]!==31||compressed[1]!==139||compressed[2]!==8)return null;
      const n=new DataView(compressed.buffer,compressed.byteOffset,compressed.byteLength).getUint32(compressed.length-4,true);
      if(n>262144)return null;
      const data=codec.inflate(compressed);if(data.length!==n||data.length>262144)return null;
      for(let i=0;i<data.length;i+=8192)text+=String.fromCharCode(...data.subarray(i,i+8192));
      if(!/^(?:touchControlOpacity|mouseSensitivity|key_key\.forward|renderDistance|fov|version|invertYMouse):/m.test(text)||text.includes('\0'))return null;
    }
    const line='touchControlOpacity:'+value;
    const existing=/^touchControlOpacity:[^\r\n]*/gm;
    const updated=existing.test(text)?text.replace(existing,line):text+(text&&!text.endsWith('\n')?'\n':'')+line+'\n';
    if(updated===text)return raw;
    const bytes=Uint8Array.from(updated,c=>c.charCodeAt(0));
    const output=codec.gzip(bytes);
    return codec.encode(output);
  }
  if(typeof window==='undefined'){globalThis.TouchDisplayTest={adjust};return;}
  try{
    if(!/^\/play\/(?:index\.html)?$/.test(location.pathname))return;
    const query=new URLSearchParams(location.search),explicit=query.get('touch');
    if(explicit!=='0'&&explicit!=='1'&&!(navigator.maxTouchPoints>0))return;
    const marker='hibiki.touchHudHidden.v1',store=window.localStorage;
    if(explicit!=='0'&&explicit!=='1'&&store.getItem(marker)==='1')return;
    const pako=window.pako;if(typeof pako?.inflate!=='function'||typeof pako?.gzip!=='function')return;
    const namespace=window.eaglercraftXOptsHints?.localStorageNamespace||'_eaglercraftX';
    const key=namespace+'.g';
    const codec={
      decode:s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),
      encode:a=>{let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);},
      inflate:a=>pako.inflate(a),gzip:a=>pako.gzip(a)
    };
    const old=store.getItem(key),next=adjust(old,codec,explicit==='1'?'1.0':'0.0');
    if(next===null)return; // Unknown settings format: never overwrite it.
    if(next!==old){
      if(store.getItem(key)!==old)return; // Another tab updated it.
      store.setItem(key,next);
    }
    store.setItem(marker,'1');
  }catch{} // A storage/codec error must never interrupt game startup.
})();
