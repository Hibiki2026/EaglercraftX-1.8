import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const codec={decode:s=>new Uint8Array(Buffer.from(s,'base64')),encode:a=>Buffer.from(a).toString('base64'),inflate:a=>new Uint8Array(gunzipSync(a)),gzip:a=>new Uint8Array(gzipSync(a))};
const pack=s=>gzipSync(Buffer.from(s)).toString('base64');
const unpack=s=>gunzipSync(Buffer.from(s,'base64')).toString('utf8');
test('Touch hide uses inflate-only pako and preserves the rest of browser settings',()=>{
  const source=readFileSync(new URL('../relay/touch-display.js',import.meta.url),'utf8');
  const store=new Map([['_eaglercraftX.g',pack('mouseSensitivity:0.4\ntouchControlOpacity:1.0\n')],['unrelated','keep']]);
  const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const launch=(search='',touch=5)=>runInNewContext(source,{window:{localStorage,pako:{inflate:gunzipSync}},location:{pathname:'/play/',search},navigator:{maxTouchPoints:touch},URLSearchParams,atob,btoa});
  launch('',0);assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:1.0/);
  launch();assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:0.0/);
  assert.equal(store.get('unrelated'),'keep');
  const old=store.get('_eaglercraftX.g');
  launch();assert.equal(store.get('_eaglercraftX.g'),old);
  store.set('_eaglercraftX.g','invalid');launch();assert.equal(store.get('_eaglercraftX.g'),'invalid');
});
test('Japanese is the default and existing English changes once without resetting other choices',()=>{
  const source=readFileSync(new URL('../relay/touch-display.js',import.meta.url),'utf8');
  const config=readFileSync(new URL('../relay/config.js',import.meta.url),'utf8');
  const location={protocol:'https:',host:'example.org',pathname:'/play/',search:''};
  const settings={};
  runInNewContext(config,{window:{eaglercraftXOptsHints:settings},location});
  assert.equal(settings.lang,'ja_JP');
  for(const language of ['en_US','fr_FR','ja_JP']){
    const key='_eaglercraftX.g';
    const store=new Map([[key,pack('lang:'+language+'\r\nlastServer:日本語\r\n')]]);
    const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
    const run=()=>runInNewContext(source,{window:{localStorage,pako:{inflate:gunzipSync}},location,navigator:{maxTouchPoints:0},URLSearchParams,atob,btoa});
    run();
    assert.equal(unpack(store.get(key)),'lang:'+(language==='en_US'?'ja_JP':language)+'\r\nlastServer:日本語\r\n');
    store.set(key,pack('lang:en_US\n'));
    run();
    assert.equal(unpack(store.get(key)),'lang:en_US\n');
  }
});

test('terrain profile updates old defaults once while preserving other settings',()=>{
  const source=readFileSync(new URL('../relay/touch-display.js',import.meta.url),'utf8');
  const key='_eaglercraftX.g';
  const store=new Map([['hibiki.defaultJapanese.v1','1'],['other','keep']]);
  const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const run=(search='')=>runInNewContext(source,{
    window:{localStorage,pako:{inflate:codec.inflate},eaglercraftXOptsHints:{finishOnSwap:false}},
    location:{pathname:'/play/',search},navigator:{maxTouchPoints:0},URLSearchParams,atob,btoa});
  const old=pack('renderDistance:8\r\nmouseSensitivity:0.19\r\nlang:en_US\r\nparticles:2\r\nmaxFps:40\r\n');
  store.set(key,old);
  run('?quality=native');
  assert.match(unpack(store.get(key)),/fov:1.0/);
  assert.match(unpack(store.get(key)),/renderDistance:8/);
  run();
  const result=unpack(store.get(key));
  assert.ok(result.startsWith('renderDistance:2\r\nmouseSensitivity:0.68\r\nlang:en_US\r\nparticles:2\r\nmaxFps:40\r\n'));
  assert.match(result,/connectedTexturesOF:0/);
  assert.match(result,/enableVsyncEag:true/);
  assert.equal(store.get('other'),'keep');
  store.set(key,old);
  run();
  assert.equal(store.get(key),old);
  store.clear();
  run();
  assert.match(unpack(store.get(key)),/renderDistance:2/);
});

test('texture mipmaps migrate once, respect explicit low/native and preserve positive custom levels',()=>{
  const source=readFileSync(new URL('../relay/touch-display.js',import.meta.url),'utf8');
  const key='_eaglercraftX.g';
  for(const [old,expected] of [[0,2],[1,1],[4,4]]){
    const store=new Map([[key,pack('lang:ja_JP\nmipmapLevels:'+old+'\n')],['hibiki.terrain.v1','1']]);
    const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
    const run=search=>runInNewContext(source,{window:{localStorage,pako:{inflate:codec.inflate},eaglercraftXOptsHints:{finishOnSwap:false}},
      location:{pathname:'/play/',search},navigator:{maxTouchPoints:0},URLSearchParams,atob,btoa});
    for(const explicit of ['?quality=native','?quality=low']){
      run(explicit);assert.match(unpack(store.get(key)),new RegExp('mipmapLevels:'+old+'\\n'));
      assert.equal(store.get('hibiki.sharperTextures.v1'),undefined);
    }
    run('');assert.match(unpack(store.get(key)),new RegExp('mipmapLevels:'+expected+'\\n'));
    store.set(key,pack('lang:ja_JP\nmipmapLevels:0\n'));run('');
    assert.match(unpack(store.get(key)),/mipmapLevels:0\n/);
  }
});
