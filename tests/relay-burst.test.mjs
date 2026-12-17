import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {randomBytes} from 'node:crypto';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../relay/node.mjs',import.meta.url),'utf8');
const part=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end));

test('synchronous relay bursts share the waiting HTTP poll in FIFO order',async()=>{
  const origin='https://example.test';
  let peer;
  const lobby={sockets:new Map(),attach(s){peer=s;this.sockets.set(s,{});},remove(s){this.sockets.delete(s);}};
  const context={lobby,origin,Buffer,randomBytes,queueMicrotask,setTimeout,clearTimeout,
    setInterval:()=>({unref(){}})};
  const handle=runInNewContext(part('function makeHttpRelay(', 'async function probeHttp(')+'\nmakeHttpRelay(lobby,origin);',context);
  function request(action,method,token){
    const req=Object.assign(new EventEmitter(),{method,headers:{origin,'x-relay-session':token},resume(){}});
    let resolve;
    const promise=new Promise(r=>resolve=r);
    const res=Object.assign(new EventEmitter(),{headers:{},setHeader(k,v){this.headers[k]=v;},
      writeHead(status){this.statusCode=status;return this;},end(data){resolve(data);}});
    assert.ok(handle(req,res,'/relay-http/'+action));
    return promise;
  }
  const token=await request('open','POST');
  const waiting=request('poll','GET',token);
  for(const n of [10,20,30])peer.send(Uint8Array.of(n));
  const body=await waiting;
  assert.deepEqual([...body],[0,0,0,1,10,0,0,0,1,20,0,0,0,1,30]);
  assert.equal(peer.bufferedAmount,0);
  await request('close','POST',token);
});

test('browser yields during expensive packet bursts without dropping or reordering',async()=>{
  class Socket {}
  class Close extends Event{constructor(type,options){super(type);Object.assign(this,options);}}
  let now=0,yields=0;
  const frame=new Uint8Array([0,0,0,1,1,0,0,0,1,2,0,0,0,1,3]);
  const window={WebSocket:Socket};
  const context={window,location:new URL('https://example.test/play/'),URL,EventTarget,Event,
    MessageEvent,CloseEvent:Close,DOMException,ArrayBuffer,DataView,Uint8Array,Blob,
    TextDecoder,AbortController,performance:{now:()=>now},clearTimeout,
    setTimeout(fn,delay){if(delay===0)yields++;return setTimeout(fn,delay);},
    fetch:async url=>{
      const bytes=url.endsWith('open')?new TextEncoder().encode('1'.repeat(48)):frame;
      return {ok:true,arrayBuffer:async()=>bytes.buffer,headers:{get:()=>url.endsWith('poll')?'1000':null}};
    }};
  runInNewContext(part('function relayClient()', 'function makeHttpRelay(')+'\nrelayClient();',context);
  const socket=new window.WebSocket('wss://example.test/relay/');
  socket.binaryType='arraybuffer';
  const seen=[];
  socket.addEventListener('message',e=>{seen.push(new Uint8Array(e.data)[0]);now+=9;});
  await new Promise((resolve,reject)=>{
    socket.addEventListener('close',e=>e.code===1000?resolve():reject(Error('unexpected close '+e.code)));
  });
  assert.deepEqual(seen,[1,2,3]);
  assert.equal(yields,2);
});

test('host presence follows the actual relay hello and socket closure',async()=>{
  class Socket{}
  class Close extends Event{constructor(type,options){super(type);Object.assign(this,options);}}
  const window=new EventTarget();window.WebSocket=Socket;window.__lbPresenceId='a'.repeat(32);
  const links=[],requests=[];
  window.addEventListener('lb-online-link',e=>links.push(e.detail.active));
  const frame=Uint8Array.from([0,0,0,11,0,1,1,7,...Buffer.from('ABCDEFG')]);
  const context={window,location:new URL('https://example.test/play/'),URL,EventTarget,Event,CustomEvent,
    MessageEvent,CloseEvent:Close,DOMException,ArrayBuffer,DataView,Uint8Array,Blob,TextDecoder,
    AbortController,performance,setTimeout,clearTimeout,fetch:async(url,opts)=>{
      requests.push([url,opts.headers]);
      const bytes=url.endsWith('open')?new TextEncoder().encode('1'.repeat(48)):frame;
      return {ok:true,arrayBuffer:async()=>bytes.buffer,headers:{get:()=>url.endsWith('poll')?'1000':null}};
    }};
  runInNewContext(part('function relayClient()', 'function makeHttpRelay(')+'\nrelayClient();',context);
  const socket=new window.WebSocket('wss://example.test/relay/');
  socket.binaryType='arraybuffer';
  await new Promise(resolve=>socket.addEventListener('close',resolve));
  assert.deepEqual(links,[true,false]);
  assert.equal(requests[0][1]['X-Hibiki-Presence'],window.__lbPresenceId);
});
