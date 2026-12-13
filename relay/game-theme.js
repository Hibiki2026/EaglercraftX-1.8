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
  const family = '"Hiragino Sans","Yu Gothic UI","Meiryo","Noto Sans CJK JP",system-ui,sans-serif';
  function paint(hash,w,h) {
    // Leave every font atlas intact, including narrow Latin glyphs.
    if ([0xf9ffc462,0x7badb298,0xf15ceb13].includes(hash)) {
      const status=document.getElementById('gameWillLaunchIn');
      if(status){
        status.textContent=hash===0xf15ceb13?'メニューを準備中…':'素材を読み込み中…';
        return false;
      }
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
      window.dispatchEvent(new Event('lb-menu-ready'));
      // The game slices the left and right halves for short buttons.
      // Keep horizontal stretches solid and leave the adjacent HUD intact.
      function tile(x,y,width,height,r,color){
        ctx.fillStyle=color;
        ctx.beginPath();
        if(ctx.roundRect) ctx.roundRect(x,y,width,height,r);
        else ctx.rect(x,y,width,height);
        ctx.fill();
      }
      for (const [y,edge,fill] of [[46,'#27384c','#101e2f'],[66,'#41658a','#142d49'],[86,'#89d8ff','#15578a']]) {
        ctx.clearRect(0,y,200,20);
        tile(0,y,200,20,5,edge);
        tile(1,y+1,198,18,4,fill);
      }
      // Language shortcut in the two widget states.
      for(const y of [106,126]){
        ctx.clearRect(0,y,20,20);
        tile(0,y,20,20,5,y===106?'#142d49':'#15578a');
        ctx.strokeStyle='#95dfff';
        ctx.lineWidth=1.1;
        ctx.beginPath();ctx.arc(10,y+10,6,0,Math.PI*2);ctx.stroke();
        ctx.beginPath();ctx.ellipse(10,y+10,2.5,6,0,0,Math.PI*2);
        ctx.moveTo(4,y+10);ctx.lineTo(16,y+10);ctx.stroke();
      }
    } else if (scenery.has(hash)) {
      ctx.fillStyle='rgba(4,20,47,.81)';
      ctx.fillRect(0,0,w,h);
    } else if (hash===0x9dd38bc8) {
      titleLoaded=true;
      if(proto.drawImage===themedDraw) proto.drawImage=draw;
      // Two UV strips make up the title. Preserve the separate Realms region.
      ctx.clearRect(0,0,256,89);
      ctx.font='700 26px '+family;
      ctx.textBaseline='alphabetic';
      ctx.textAlign='right';
      ctx.fillStyle='#eff7ff';
      ctx.fillText('LINK',97,29,92);
      // The engine can swap the middle two strips. Use matching chevrons.
      for(const x of [99,129]){
        ctx.strokeStyle='#74c8ff';
        ctx.lineWidth=5;
        ctx.beginPath();
        ctx.moveTo(x+7,12);
        ctx.lineTo(x+16,21);
        ctx.lineTo(x+7,30);
        ctx.stroke();
      }
      ctx.textAlign='left';
      ctx.fillStyle='#74c8ff';
      ctx.fillText('BASE',3,74,90);
    } else return false;
    return true;
  }
  function themedDraw(source,...args) {
    const w=source?.width,h=source?.height;
    if (args.length===4 && args[0]===0 && args[1]===0 && w===h &&
        (w===256 || (!titleLoaded && (w===192 || w===128 || (menu && w===16))))) {
      try {
        if(scratch.width!==w || scratch.height!==h){
          scratch.width=w;
          scratch.height=h;
        } else ctx.clearRect(0,0,w,h);
        draw.call(ctx,source,0,0);
        if (paint(fingerprint(w,h),w,h)) source=scratch;
        if(w===16) menu=false;
      } catch { /* Unsupported image source: use the original. */ }
    }
    return draw.call(this,source,...args);
  }
  proto.drawImage=themedDraw;
})();
