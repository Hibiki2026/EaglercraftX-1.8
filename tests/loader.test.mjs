import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext,Script} from 'node:vm';
const read=file=>readFileSync(file,'utf8');
test('interactive loading precedes both original signed tags and starts without a countdown',()=>{
  execFileSync(process.execPath,['relay/build.mjs']);
  const html=read('dist/play/index.html');
  const tags=s=>s.match(/<script type="application\/octet-stream"[^>]*>[^<]*<\/script>/g);
  const resources=tags(html);
  assert.equal(resources.length,2);
  assert.ok(resources.every((tag,i)=>tag===tags(read('index.html'))[i]));
  assert.ok(html.indexOf('id="lb-star"')>0 && html.indexOf('id="lb-star"')<html.indexOf(resources[0]));
  assert.ok(!html.includes('launchCountdownNumber'));
  for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
    if(!m[1].includes('octet-stream')) new Script(m[2]);
  }
});
test('HUD keeps CSS resolution on desktop; touch tablets use a stable modest cap',()=>{
  function ratio(innerWidth,innerHeight,devicePixelRatio,search='',maxTouchPoints=0){
    const window={devicePixelRatio,eaglercraftXOptsHints:{}};
    runInNewContext(read('relay/config.js'),{window,innerWidth,innerHeight,URLSearchParams,navigator:{maxTouchPoints},location:{protocol:'https:',pathname:'/play/',host:'test',search}});
    return window.devicePixelRatio;
  }
  assert.equal(ratio(768,1024,2),1);
  assert.equal(ratio(320,568,3),1.5);
  assert.equal(ratio(1024,768,2,'?quality=native'),2);
  assert.equal(ratio(1440,900,1),1);
  assert.equal(ratio(1000,800,2),1);
  assert.equal(ratio(1024,768,2),1);
  assert.equal(ratio(1024,768,2,'?quality=low'),0.625);
  assert.equal(ratio(1920,1080,0.9),0.9);
  assert.ok(ratio(1440,900,1,'?quality=low')<0.54);
  const ipad=ratio(1024,768,2,'',5);
  assert.ok(ipad>=0.65 && ipad<0.70);
  assert.equal(ratio(768,1024,2,'',5),ipad);
  assert.equal(ratio(1366,1024,2,'',5),0.65);
  assert.equal(ratio(1024,768,2,'?quality=sharp',5),1);
  assert.equal(ratio(1024,768,2,'?quality=native',5),2);
  assert.equal(ratio(320,568,3,'',5),1.5);
});

test('only the game WebGL context switches to synchronized presentation',()=>{
  class Canvas {getContext(type,opts){return opts}}
  const original=Canvas.prototype.getContext;
  const opts={};
  const window={HTMLCanvasElement:Canvas,eaglercraftXOptsHints:opts};
  runInNewContext(read('relay/config.js'),{window,URLSearchParams,location:{protocol:'https:',pathname:'/play/',host:'test',search:''}});
  const input={powerPreference:'high-performance',desynchronized:true,alpha:false};
  assert.equal(new Canvas().getContext('2d',input),input);
  const gl=new Canvas().getContext('webgl2',input);
  assert.equal(gl.desynchronized,false);
  assert.equal(gl.alpha,false);
  assert.equal(opts.finishOnSwap,false);
  assert.equal(Canvas.prototype.getContext,original);
});
test('tablet disables only redundant default MSAA; native and sharp keep it',()=>{
  for(const quality of ['', '?quality=native', '?quality=sharp']){
    class Canvas {getContext(type,opts){return opts;}}
    const window={HTMLCanvasElement:Canvas,eaglercraftXOptsHints:{}};
    runInNewContext(read('relay/config.js'),{window,navigator:{maxTouchPoints:5},URLSearchParams,
      location:{protocol:'https:',pathname:'/play/',host:'test',search:quality}});
    const input={powerPreference:'high-performance',desynchronized:true,antialias:true};
    assert.equal(new Canvas().getContext('2d',input).antialias,true);
    assert.equal(new Canvas().getContext('webgl2',input).antialias,quality!=='');
  }
});

test('slow movement never changes resolution',()=>{
  let now=100;
  const events={};
  class Canvas {getContext(){return {blitFramebuffer(){}}}}
  const window={HTMLCanvasElement:Canvas,devicePixelRatio:2,eaglercraftXOptsHints:{},
    addEventListener:(type,fn)=>events[type]=fn};
  runInNewContext(read('relay/config.js'),{window,document:{hidden:false},performance:{now:()=>now},
    innerWidth:1024,innerHeight:768,URLSearchParams,location:{protocol:'https:',pathname:'/play/',host:'test',search:''}});
  const gl=new Canvas().getContext('webgl2',{powerPreference:'high-performance',desynchronized:true});
  function frames(n,ms,mask=16384){
    while(n--){now+=ms;gl.blitFramebuffer(0,0,800,600,0,0,800,600,mask,9728);}
  }
  events.keydown?.({code:'KeyW'});
  frames(150,60);
  assert.equal(window.devicePixelRatio,1);
});

test('only the full presentation blit discards depth before copying color',()=>{
  const calls=[];
  const gl={canvas:{width:800,height:600},READ_FRAMEBUFFER:36008,DEPTH_ATTACHMENT:36096,
    invalidateFramebuffer(target,list){calls.push([target,...list]);},
    blitFramebuffer(...args){calls.push(args[8]);}};
  const window={devicePixelRatio:1,addEventListener(){}};
  const context={window,innerWidth:800,innerHeight:600,location:{protocol:'file:',search:''},URLSearchParams,gl};
  runInNewContext(read('relay/config.js')+'\ntrackWorldFrames(gl);',context);
  for(const mask of [256,16384])gl.blitFramebuffer(0,0,800,600,0,0,800,600,mask,9728);
  gl.blitFramebuffer(0,0,400,300,0,0,800,600,16384,9728);
  assert.deepEqual(calls,[256,[36008,36096],16384,16384]);
});

test('actual presentation cadence backs off during stalls and recovers terrain throughput',()=>{
  const samples=[];
  const window={eaglercraftXOptsHints:{}};
  const context={window,URLSearchParams,location:{protocol:'https:',pathname:'/play/',host:'test',search:''},
    samples};
  runInNewContext(read('relay/config.js')+'\nvar pace=terrainFramePacer(n=>samples.push(n));',context);
  let now=0;
  const frames=(count,ms)=>{while(count--)context.pace(now+=ms);};
  frames(60,1000/60);
  assert.equal(samples.at(-1),8);
  frames(48,40);
  assert.equal(samples.at(-1),3.5);
  frames(60,1000/60);
  assert.equal(samples.at(-1),8);
  context.pace(now+5000);
  assert.equal(samples.at(-1),5);
  context.pace(now+5001,false);
  assert.equal(samples.at(-1),5);
  assert.ok(samples.every(n=>n>=3.5&&n<=8));
});

test('automatic tablet resolution sharpens gradually only during world play, without resizing under touch',()=>{
  let now=0;
  const events={};
  const window={devicePixelRatio:2,eaglercraftXOptsHints:{},
    addEventListener:(type,fn)=>events[type]=fn};
  runInNewContext(read('relay/config.js'),{window,innerWidth:1366,innerHeight:1024,URLSearchParams,
    navigator:{maxTouchPoints:5},location:{protocol:'https:',pathname:'/play/',host:'test',search:''}});
  const initial=window.devicePixelRatio;
  const frames=(n,ms,visible=true)=>{while(n--)window.__lbSampleResolution(now+=ms,visible);};
  frames(720,1000/60);
  assert.equal(window.devicePixelRatio,initial);
  events['lb-game-view']({detail:{view:'play',inWorld:true}});
  events.touchstart({touches:[{}]});
  frames(720,1000/60);
  assert.equal(window.devicePixelRatio,initial);
  events.touchend({touches:[]});
  frames(2,1000/60);
  assert.ok(window.devicePixelRatio>initial);
  const trial=window.devicePixelRatio;
  frames(90,40);
  assert.equal(window.devicePixelRatio,trial); // resize cooldown
  frames(80,40);
  assert.equal(window.devicePixelRatio,initial);
  frames(1000,1000/60);
  assert.equal(window.devicePixelRatio,initial); // failed-trial cooldown
  frames(1200,1000/60);
  assert.ok(window.devicePixelRatio>initial);
  frames(3000,1000/60);
  assert.equal(window.devicePixelRatio,1);
  frames(1200,1000/60,false);
  assert.equal(window.devicePixelRatio,1);
  events['lb-game-view']({detail:{view:'menu',inWorld:false}});
  frames(600,40);
  assert.equal(window.devicePixelRatio,1);
});
