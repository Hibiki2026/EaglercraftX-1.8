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
test('HUD keeps CSS resolution by default, with explicit low and native overrides',()=>{
  function ratio(innerWidth,innerHeight,devicePixelRatio,search=''){
    const window={devicePixelRatio,eaglercraftXOptsHints:{}};
    runInNewContext(read('relay/config.js'),{window,innerWidth,innerHeight,URLSearchParams,location:{protocol:'https:',pathname:'/play/',host:'test',search}});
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
});

test('only the game WebGL context switches to synchronized presentation',()=>{
  class Canvas {getContext(type,opts){return opts}}
  const original=Canvas.prototype.getContext;
  const opts={};
  const window={HTMLCanvasElement:Canvas,eaglercraftXOptsHints:opts};
  runInNewContext(read('relay/config.js'),{window,location:{protocol:'https:',pathname:'/play/',host:'test',search:''}});
  const input={powerPreference:'high-performance',desynchronized:true,alpha:false};
  assert.equal(new Canvas().getContext('2d',input),input);
  const gl=new Canvas().getContext('webgl2',input);
  assert.equal(gl.desynchronized,false);
  assert.equal(gl.alpha,false);
  assert.equal(opts.finishOnSwap,false);
  assert.equal(Canvas.prototype.getContext,original);
});
