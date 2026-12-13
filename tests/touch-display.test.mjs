import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import '../relay/touch-display.js';
const {adjust}=globalThis.TouchDisplayTest;
const codec={decode:s=>new Uint8Array(Buffer.from(s,'base64')),encode:a=>Buffer.from(a).toString('base64'),inflate:a=>new Uint8Array(gunzipSync(a)),gzip:a=>new Uint8Array(gzipSync(a))};
const pack=s=>gzipSync(Buffer.from(s)).toString('base64');
const unpack=s=>gunzipSync(Buffer.from(s,'base64')).toString('utf8');
test('Only the touch opacity setting changes, including Unicode and CRLF',()=>{
  const original='mouseSensitivity:0.4\r\nlastServer:日本語\r\ntouchControlOpacity:0.75\r\nkey_key.forward:17\r\n';
  assert.equal(unpack(adjust(pack(original),codec,'0.0')),original.replace('0.75','0.0'));
});
test('New settings and explicit restoration work; unknown data is untouched',()=>{
  assert.equal(unpack(adjust(null,codec,'0.0')),'touchControlOpacity:0.0\n');
  assert.equal(unpack(adjust(pack('mouseSensitivity:0.3\n'),codec,'1.0')),'mouseSensitivity:0.3\ntouchControlOpacity:1.0\n');
  assert.equal(adjust(pack('unknown:data'),codec,'0.0'),null);
  assert.equal(adjust('invalid',codec,'0.0'),null);
});
test('Touch hide runs once and preserves the rest of browser settings',()=>{
  const source=readFileSync(new URL('../relay/touch-display.js',import.meta.url),'utf8');
  const store=new Map([['_eaglercraftX.g',pack('mouseSensitivity:0.4\ntouchControlOpacity:1.0\n')],['unrelated','keep']]);
  const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const launch=(search='',touch=5)=>runInNewContext(source,{window:{localStorage,pako:codec},location:{pathname:'/play/',search},navigator:{maxTouchPoints:touch},URLSearchParams,atob,btoa});
  launch('',0);assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:1.0/);
  launch();assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:0.0/);
  assert.equal(store.get('unrelated'),'keep');
  launch('?touch=1');assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:1.0/);
  launch();assert.match(unpack(store.get('_eaglercraftX.g')),/Opacity:1.0/);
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
    const run=()=>runInNewContext(source,{window:{localStorage,pako:codec},location,navigator:{maxTouchPoints:0},URLSearchParams,atob,btoa});
    run();
    assert.equal(unpack(store.get(key)),'lang:'+(language==='en_US'?'ja_JP':language)+'\r\nlastServer:日本語\r\n');
    store.set(key,pack('lang:en_US\n'));
    run();
    assert.equal(unpack(store.get(key)),'lang:en_US\n');
  }
});

test('terrain profile updates old defaults once without changing input or worlds',()=>{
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
  assert.ok(result.startsWith('renderDistance:2\r\nmouseSensitivity:0.19\r\nlang:en_US\r\nparticles:2\r\nmaxFps:40\r\n'));
  assert.match(result,/enableVsyncEag:true/);
  assert.equal(store.get('other'),'keep');
  store.set(key,old);
  run();
  assert.equal(store.get(key),old);
  store.clear();
  run();
  assert.match(unpack(store.get(key)),/renderDistance:2/);
});
