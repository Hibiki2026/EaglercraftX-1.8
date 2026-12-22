import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {gzipSync,gunzipSync} from 'node:zlib';
import '../relay/controls.js';

test('stick supports all eight directions and a neutral center',()=>{
  const dir=globalThis.stickDirections;
  assert.deepEqual(dir(3,1,30),[]);
  const expected=['D','DS','S','SA','A','AW','W','WD'];
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    assert.equal(dir(90*Math.cos(a),90*Math.sin(a),30).join(''),expected[i]);
  }
});

test('sensitivity is raised once and never reduces a higher setting',()=>{
  const js=readFileSync('relay/touch-display.js','utf8');
  for(const [before,after] of [[0.5,0.68],[0.85,0.85]]){
    const store=new Map([['hibiki.defaultJapanese.v1','1'],['hibiki.smoothFrames.v2','1'],['hibiki.wideView.v1','1'],['hibiki.terrain.v1','1'],['hibiki.sharperTextures.v1','1']]);
    const key='_eaglercraftX.g';
    const save=n=>store.set(key,gzipSync('mouseSensitivity:'+n+'\nlang:ja_JP\n').toString('base64'));
    const load=()=>gunzipSync(Buffer.from(store.get(key),'base64')).toString();
    const run=()=>runInNewContext(js,{window:{eaglercraftXOptsHints:{finishOnSwap:false},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},pako:{inflate:gunzipSync}},navigator:{maxTouchPoints:0},location:{pathname:'/play/',search:''},atob,btoa,URLSearchParams});
    save(before);run();assert.equal(load(),'mouseSensitivity:'+after+'\nlang:ja_JP\n');
    save(0.2);run();assert.equal(load(),'mouseSensitivity:0.2\nlang:ja_JP\n');
  }
});

test('slot predictions require agreement, reset on close and separate modes',()=>{
  const predict=globalThis.slotModel();
  const a={x:50,y:100,mode:0},b={x:180,y:220,mode:0};
  for(const point of [a,b,a,b])assert.equal(predict(point,10),undefined);
  assert.equal(predict({...a,x:54},10),b);
  predict(null);
  assert.equal(predict({...a,mode:1},10),undefined);
});

test('full light replaces only matching light grids while enabled',()=>{
  let sent;
  class GL{canvas={closest:()=>true};texSubImage2D(...args){sent=args[8];}}
  const gl=new GL(),original=gl.texSubImage2D;
  const grid=new Uint8Array(1024);
  for(let i=0;i<256;i++)grid.set([(i%16)*17,0,(i>>4)*17,255],4*i);
  const upload=data=>gl.texSubImage2D(3553,0,0,0,16,16,6408,5121,data);
  const events={};
  const node={classList:{toggle(){},remove(){}},setAttribute(){},addEventListener(){},querySelector(){return {};},append(){},blur(){}};
  runInNewContext(readFileSync('relay/light.js','utf8'),{
    window:{WebGL2RenderingContext:GL,addEventListener:(key,f)=>events[key]=f},
    location:{pathname:'/play/'},document:{createElement:()=>node,getElementById:()=>null,body:node,head:node},
    Uint8Array,setTimeout(){},clearTimeout(){}
  });
  assert.equal(gl.texSubImage2D,original);
  events['lb-menu-ready']();upload(grid);assert.equal(sent,grid);
  node.onclick();upload(grid);assert.ok(sent.every(x=>x===255));
  const tile=grid.slice();tile[43]=0;upload(tile);assert.equal(sent,tile);
  node.onclick();upload(grid);assert.equal(sent,grid);
  assert.equal(gl.texSubImage2D,original);
});
