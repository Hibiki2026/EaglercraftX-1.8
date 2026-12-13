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
    const store=new Map([['hibiki.defaultJapanese.v1','1'],['hibiki.smoothFrames.v2','1'],['hibiki.wideView.v1','1'],['hibiki.terrain.v1','1']]);
    const key='_eaglercraftX.g';
    const save=n=>store.set(key,gzipSync('mouseSensitivity:'+n+'\nlang:ja_JP\n').toString('base64'));
    const load=()=>gunzipSync(Buffer.from(store.get(key),'base64')).toString();
    const run=()=>runInNewContext(js,{window:{eaglercraftXOptsHints:{finishOnSwap:false},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},pako:{inflate:gunzipSync}},navigator:{maxTouchPoints:0},location:{pathname:'/play/',search:''},atob,btoa,URLSearchParams});
    save(before);run();assert.equal(load(),'mouseSensitivity:'+after+'\nlang:ja_JP\n');
    save(0.2);run();assert.equal(load(),'mouseSensitivity:0.2\nlang:ja_JP\n');
  }
});
