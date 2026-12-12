// Browser-side theme for the u53 menu textures. Keep signed downloads unchanged.
(() => {
  if (new URLSearchParams(location.search).get('theme') === 'classic') return;
  const proto = window.CanvasRenderingContext2D?.prototype;
  if (!proto) return;
  const draw = proto.drawImage;
  const scenery = new Set([0xd293c909,0x497c0226,0x8fc36767,0xaec2a7ed,0x628f501f,0x999d1ac9]);
  const scratch = document.createElement('canvas');
  const ctx = scratch.getContext('2d', {willReadFrequently:true});
  if (!ctx) return;
  let titleLoaded=false, menu = false, atlasLoaded = false, splashTimer;
  const style = document.createElement('style');
  style.textContent = 'html.lb-boot #game_frame canvas{filter:invert(1)}';
  document.head.append(style);
  function finishBoot() {
    clearTimeout(splashTimer);
    document.documentElement.classList.remove('lb-boot');
  }
  function fingerprint(w,h) {
    const bytes = ctx.getImageData(0,0,w,h).data;
    let hash = 2166136261;
    for(let i=0;i<bytes.length;i+=4){
      // Ignore premultiplication differences at translucent edges.
      const opaque = bytes[i+3] === 255;
      for(let j=0;j<4;j++) hash = Math.imul(hash ^ (opaque || j===3 ? bytes[i+j] : 0),16777619);
    }
    return hash >>> 0;
  }
  function label(text,y,size,color,width) {
    ctx.textAlign='center';
    ctx.font='bold '+size+'px '+family;
    ctx.fillStyle=color;
    ctx.fillText(text,scratch.width/2,y,width);
  }
  // u53 Unicode pages, identified by decoded pixels. Keep the original
  // 16px cells and advance widths so buttons and cursor positions still match.
  const pages = new Map([
    [0x8292859d,0x00],
    [0x168533d9,0x30],
    [0xd7cc4ec9,0x4e],
    [0x44f35c15,0x4f],
    [0x9c9c3d5d,0x50],
    [0xe28f3b7d,0x51],
    [0xd8659d89,0x52],
    [0x88c22a15,0x53],
    [0xa4828bd5,0x54],
    [0xb2a68a9,0x55],
    [0x28286745,0x56],
    [0xcf9e15ed,0x57],
    [0x20484d7d,0x58],
    [0x254f6381,0x59],
    [0xbc53bf65,0x5a],
    [0x95438b29,0x5b],
    [0x8257e945,0x5c],
    [0xc5274d95,0x5d],
    [0x835a8275,0x5e],
    [0x5a28386d,0x5f],
    [0xe88e6b6d,0x60],
    [0x46944b15,0x61],
    [0x855217f1,0x62],
    [0xa4242c15,0x63],
    [0x4127efe5,0x64],
    [0xc91371a9,0x65],
    [0x40b69231,0x66],
    [0x1cd61611,0x67],
    [0x6765a145,0x68],
    [0x3a765541,0x69],
    [0x3ce7fead,0x6a],
    [0xcf445181,0x6b],
    [0xe25d972d,0x6c],
    [0x9320bde9,0x6d],
    [0x3e0a6085,0x6e],
    [0xc7648a81,0x6f],
    [0x28fdc9,0x70],
    [0xfaca6b3d,0x71],
    [0xf3abb779,0x72],
    [0xa6356ca9,0x73],
    [0xb54b667d,0x74],
    [0xf7a42a2d,0x75],
    [0x7341cbb9,0x76],
    [0x10c8a33d,0x77],
    [0x20631b71,0x78],
    [0x6ee3a3b9,0x79],
    [0xed93e72d,0x7a],
    [0x5ab23ea5,0x7b],
    [0xb027aa9d,0x7c],
    [0x9ff15231,0x7d],
    [0xeb5afa95,0x7e],
    [0x8723e8f1,0x7f],
    [0xa60ed969,0x80],
    [0x42365e29,0x81],
    [0xda662f59,0x82],
    [0x2f82cd21,0x83],
    [0xff291ad9,0x84],
    [0x86524d35,0x85],
    [0xaafc36d,0x86],
    [0x307513f9,0x87],
    [0x3bd94f75,0x88],
    [0x21eeb31,0x89],
    [0x3fd3fda1,0x8a],
    [0x59f7c855,0x8b],
    [0xbb49e425,0x8c],
    [0xabd305d5,0x8d],
    [0x99a670d9,0x8e],
    [0xea77879,0x8f],
    [0x7c02ffa5,0x90],
    [0xf9a399f1,0x91],
    [0x4d698cdd,0x92],
    [0x31a6fc6d,0x93],
    [0xe8af0139,0x94],
    [0xfdcd40ed,0x95],
    [0xdef44f89,0x96],
    [0xae9c9b01,0x97],
    [0x82b1a37d,0x98],
    [0xad108be9,0x99],
    [0x424ae749,0x9a],
    [0xc259f139,0x9b],
    [0x1e781b05,0x9c],
    [0xf7978ed,0x9d],
    [0x25ec8af9,0x9e],
    [0x5b389089,0x9f]
  ]);
  const family = '"Hiragino Sans","Yu Gothic UI","Meiryo","Noto Sans CJK JP",system-ui,sans-serif';
  function typeset(page) {
    const ink=ctx.getImageData(0,0,256,256).data;
    ctx.fillStyle='white';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.font='500 14px '+family;
    for(let i=0;i<256;i++){
      const code=page*256+i;
      if (!(code>=0x3041 && code<=0x30fa || code>=0x4e00 && code<=0x9fff ||
            page===0 && /[A-Za-z0-9]/.test(String.fromCharCode(i)))) continue;
      const x=(i%16)*16, y=(i>>4)*16;
      let left=16,right=-1;
      for(let row=0;row<16;row++) for(let col=0;col<16;col++){
        if(ink[((y+row)*256+x+col)*4+3]){
          left=Math.min(left,col);
          right=Math.max(right,col);
        }
      }
      if(right<left) continue;
      if(page!==0){left=0;right=15;}
      ctx.save();
      ctx.beginPath();
      ctx.rect(x,y,16,16);
      ctx.clip();
      ctx.clearRect(x,y,16,16);
      ctx.fillText(String.fromCharCode(code),x+(left+right+1)/2,y+8,right-left+1);
      ctx.restore();
    }
    return true;
  }
  function paint(hash,w,h) {
    if (pages.has(hash)) return typeset(pages.get(hash));
    if ([0xf9ffc462,0x7badb298,0xf15ceb13].includes(hash)) {
      finishBoot();
      document.documentElement.classList.add('lb-boot');
      splashTimer=setTimeout(finishBoot,20000);
      ctx.fillStyle='#f9f1e4';
      ctx.fillRect(0,0,w,h);
      label('LINK BASE',h/2-2,w*.128,'#0c0700',w*.89);
      label('G A M E S',h/2+w*.08,w*.057,'#8b3700',w*.8);
      label(hash===0xf15ceb13?'MOJANG':'eagtek',h/2+w*.205,w*.052,'#543f2b',w*.8);
    } else if (hash===0xa57bf3df) {
      atlasLoaded=true;
      return false;
    } else if (atlasLoaded && w===128) {
      atlasLoaded=false;
      menu=true;
      return false;
    } else if (hash===0xf4c8ced8 && menu) {
      // The menu tile is shaded by the engine. Never recolor the block atlas.
      ctx.fillStyle='#35669c';
      ctx.fillRect(0,0,16,16);
      ctx.fillStyle='#4275a7';
      ctx.fillRect(0,0,1,1);
    } else if (hash===0x59c81228) {
      finishBoot();
      for (const [y,edge,fill] of [[46,'#26384b','#122033'],[66,'#385875','#1a3048'],[86,'#79caff','#245988']]) {
        ctx.clearRect(0,y,200,20);
        ctx.fillStyle=edge;
        ctx.fillRect(0,y+1,200,18);
        ctx.fillRect(1,y,198,20);
        ctx.fillStyle=fill;
        ctx.fillRect(1,y+2,198,16);
        ctx.fillRect(2,y+1,196,18);
      }
    } else if (scenery.has(hash)) {
      ctx.fillStyle='rgba(4,20,47,.81)';
      ctx.fillRect(0,0,w,h);
    } else if (hash===0x9dd38bc8) {
      titleLoaded=true;
      // Two UV strips make up the title. Preserve the separate Realms region.
      ctx.clearRect(0,0,256,89);
      ctx.font='800 37px '+family;
      ctx.textAlign='right';
      ctx.fillStyle='#eff7ff';
      ctx.fillText('LINK',97,35,94);
      // The engine can swap the middle two strips. Use matching chevrons.
      for(const x of [99,129]){
        ctx.strokeStyle='#74c8ff';
        ctx.lineWidth=5;
        ctx.beginPath();
        ctx.moveTo(x+7,10);
        ctx.lineTo(x+19,22);
        ctx.lineTo(x+7,34);
        ctx.stroke();
      }
      ctx.textAlign='left';
      ctx.fillStyle='#74c8ff';
      ctx.fillText('BASE',3,80,111);
    } else return false;
    return true;
  }
  function themedDraw(source,...args) {
    const w=source?.width,h=source?.height;
    if (args.length===4 && args[0]===0 && args[1]===0 && w===h &&
        (w===256 || (!titleLoaded && (w===192 || w===128 || (menu && w===16))))) {
      try {
        scratch.width=w;
        scratch.height=h;
        draw.call(ctx,source,0,0);
        if (paint(fingerprint(w,h),w,h)) source=scratch;
        if(w===16) menu=false;
      } catch { /* Unsupported image source: use the original. */ }
    }
    return draw.call(this,source,...args);
  }
  proto.drawImage=themedDraw;
})();
