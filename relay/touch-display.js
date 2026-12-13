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

// The launcher default covers new installs. Migrate the previous English
// default just once, leaving custom languages and future selections alone.
(() => {
  // The signed page bundles inflate-only pako. Write one uncompressed
  // DEFLATE block inside gzip for small settings files, then verify it.
  function gzipSettings(data) {
    const n=data.length;
    if(n>65535) throw new RangeError('Settings too large');
    let crc=-1;
    for(const byte of data){
      crc^=byte;
      for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const out=new Uint8Array(n+23), view=new DataView(out.buffer);
    out.set([31,139,8,0,0,0,0,0,0,255,1]);
    view.setUint16(11,n,true);
    view.setUint16(13,~n,true);
    out.set(data,15);
    view.setUint32(n+15,~crc,true);
    view.setUint32(n+19,n,true);
    const check=window.pako.inflate(out);
    if(check.length!==n || check.some((v,i)=>v!==data[i])) throw new Error('Settings check failed');
    return out;
  }
  if (typeof window==='undefined' || !/^\/play\/(?:index\.html)?$/.test(location.pathname)) return;
  try {
    const store=window.localStorage, marker='hibiki.defaultJapanese.v1';
    const languagePending=store.getItem(marker)!=='1';
    const perfMarker='hibiki.smoothFrames.v2';
    const fovMarker='hibiki.wideView.v1';
    const wide=window.eaglercraftXOptsHints?.finishOnSwap===false && store.getItem(fovMarker)!=='1';
    const tune=store.getItem(perfMarker)!=='1' && window.eaglercraftXOptsHints?.finishOnSwap===false
      && new URLSearchParams(location.search).get('quality')!=='native';
    const lookMarker='hibiki.lookSpeed.v1';
    const fastLook=window.eaglercraftXOptsHints?.finishOnSwap===false && store.getItem(lookMarker)!=='1';
    if(!languagePending && !tune && !wide && !fastLook) return;
    const key=(window.eaglercraftXOptsHints?.localStorageNamespace || '_eaglercraftX')+'.g';
    const raw=store.getItem(key);
    let text='';
    if(raw!==null){
      if(raw.length>131072) return;
      const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
      if(bytes.length<18 || bytes[0]!==31 || bytes[1]!==139 ||
        new DataView(bytes.buffer).getUint32(bytes.length-4,true)>262144) return;
      const data=window.pako.inflate(bytes);
      if(data.length>262144) return;
      for(let i=0;i<data.length;i+=8192) text+=String.fromCharCode(...data.subarray(i,i+8192));
      if(!/^(?:lang|renderDistance|mouseSensitivity|touchControlOpacity|version|key_key\.forward):/m.test(text) || text.includes('\0')) return;
    }
    let next=languagePending ? text.replace(/^lang:en_US(?=\r?$)/m,'lang:ja_JP') : text;
    if(tune || wide || fastLook){
      // Once per profile. Keep smaller distances, quieter particles and lower caps.
      const profile=tune?{renderDistance:2,particles:2,renderClouds:false,entityShadows:false,
        fancyGraphics:false,ao:0,enableDynamicLights:false,shaders:false,
        maxFps:60,enableVsyncEag:true,chunkFix:true,fxaa:0,
        mipmapLevels:1,customSkyOF:false,allowBlockAlternatives:false}:{};
      // u53 stores (degrees - 70) / 40. Keep independent of quality changes.
      if(wide) profile.fov='1.0';
      if(fastLook) profile.mouseSensitivity=0.68;
      for(const [key,initial] of Object.entries(profile)){
        const pattern=new RegExp('^'+key+':([^\\r\\n]*)','m');
        const old=next.match(pattern);
        let value=initial;
        if(old){
          const n=Number(old[1]);
          if(key==='mouseSensitivity' && n>=0.68) continue;
          if(key==='renderDistance' && n===2 || key==='particles' && n===2 ||
             key==='maxFps' && n>=10 && n<60) value=n;
          next=next.replace(pattern,key+':'+value);
        } else next+=(next && !next.endsWith('\n')?'\n':'')+key+':'+value+'\n';
      }
    }
    if(next!==text){
        const packed=gzipSettings(Uint8Array.from(next,c=>c.charCodeAt(0)));
        let out='';
        for(let i=0;i<packed.length;i+=8192) out+=String.fromCharCode(...packed.subarray(i,i+8192));
        if(store.getItem(key)!==raw) return;
        store.setItem(key,btoa(out));
    }
    if(languagePending) store.setItem(marker,'1');
    if(tune) store.setItem(perfMarker,'1');
    if(wide) store.setItem(fovMarker,'1');
    if(fastLook) store.setItem(lookMarker,'1');
  } catch {} // Private browsing or unknown data must not block startup.
})();
