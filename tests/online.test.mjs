import test from 'node:test';
import assert from 'node:assert/strict';
import {OnlinePresence,onlineHandler} from '../relay/online.mjs';
import {Lobby} from '../relay/protocol.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32);

test('counts authorized browsers once, separates rooms, expires and rejects stale writes',()=>{
  let now=0;
  const p=new OnlinePresence(()=>now,3);
  assert.equal(p.update(a,1,true),null);
  assert.equal(p.authorize('bad','room'),false);
  p.authorize(a,'first');p.authorize(b,'first');p.authorize(c,'second');
  assert.equal(p.authorize('d'.repeat(32),'third'),false);
  assert.deepEqual(p.update(a,1,true),{total:1,room:1});
  assert.deepEqual(p.update(b,1,true),{total:2,room:2});
  assert.deepEqual(p.update(c,1,true),{total:3,room:1});
  p.authorize(a,'first'); // a companion and a host use the same browser ID.
  assert.deepEqual(p.update(a,2,true),{total:3,room:2});
  assert.deepEqual(p.update(b,2,false),{total:2,room:1});
  assert.deepEqual(p.update(b,1,true),{total:2,room:1}); // delayed heartbeat
  now=46000;
  assert.deepEqual(p.update(a,3,true),{total:1,room:1});
  now=91000;
  assert.equal(p.update(c,2,true),null);
});
test('only successful host or guest relay handshakes authorize presence',t=>{
  const calls=[],lobby=new Lobby((s,room)=>calls.push([s,room]));
  t.after(()=>{for(const s of lobby.sockets.keys())lobby.remove(s);});
  function socket(){
    const s={readyState:1,out:[],send(data){this.out.push([...data]);},
      close(){this.readyState=3;lobby.remove(this);}};
    lobby.attach(s);return s;
  }
  const send=(s,bytes)=>lobby.receive(s,Uint8Array.from(bytes));
  const host=socket(),ping=socket(),guest=socket(),invalid=socket();
  send(ping,[0,3,1,0]);send(invalid,[0,1,1,8]);assert.equal(calls.length,0);
  send(host,[0,1,1,0]);
  const code=String.fromCharCode(...host.out[0].slice(4));
  send(guest,[0,2,1,code.length,...Buffer.from(code)]);
  assert.deepEqual(calls,[[host,code]]);
  const id=String.fromCharCode(...guest.out[0].slice(4));
  // Successful negotiations only; pending or failed guests don't count.
  const failed=socket();send(failed,[0,2,1,code.length,...Buffer.from(code)]);
  send(failed,[6,0]);assert.equal(calls.length,1);
  function signal(s,type,id,text){send(s,[type,id.length,...Buffer.from(id),0,text.length,...Buffer.from(text)]);}
  signal(guest,4,'',JSON.stringify({type:'offer',sdp:'v=0\r\n'}));
  signal(host,4,id,JSON.stringify({type:'answer',sdp:'v=0\r\n'}));
  signal(guest,3,'','[]');signal(host,3,id,'[]');
  send(guest,[5,id.length,...Buffer.from(id)]);
  assert.deepEqual(calls,[[host,code],[guest,code]]);
});
test('site counts anonymous visitors but only authorized players count in rooms',()=>{
  const p=new OnlinePresence(),origin='https://test.example';
  p.authorize(a,'room');
  function request(id,from=origin){
    const req={method:'POST',headers:{origin:from,'x-hibiki-presence':id,'x-hibiki-presence-seq':'1',
      'x-hibiki-browser':id,'x-hibiki-room-active':'1'},resume(){}};
    const res={status:200,setHeader(){},writeHead(n){this.status=n;return this;},end(data){this.body=data;}};
    assert.equal(onlineHandler(p,origin,req,res,'/online-presence'),true);return res;
  }
  assert.equal(request(a,'https://other.example').status,403);
  assert.deepEqual(JSON.parse(request(b).body),{site:1,total:0,room:0});
  assert.deepEqual(JSON.parse(request(a).body),{site:2,total:1,room:1});
});
test('two tabs or navigation count as one browser; closing one does not remove the other',()=>{
  let now=0;const p=new OnlinePresence(()=>now);
  assert.equal(p.updateSite(a,a,1,true),1);
  assert.equal(p.updateSite(b,a,1,true),1);
  assert.equal(p.updateSite(c,c,1,true),2);
  assert.equal(p.updateSite(a,a,2,false),2);
  assert.equal(p.updateSite(b,a,2,false),1);
  assert.equal(p.updateSite(b,a,1,true),1); // stale in-flight request
  assert.equal(p.updateSite(c,a,2,true),null); // tab ID cannot be reassigned
  now=91000;
  assert.equal(p.updateSite(a,a,3,true),1);
});
test('home and title count immediately, and room changes reuse the site heartbeat',async()=>{
  const window=new EventTarget();window.crypto={getRandomValues:v=>v.fill(10)};
  const badges=[],requests=[],schedules=[];
  const document={createElement:()=>({style:{}}),body:{append:v=>badges.push(v)}};
  const context={window,document,location:{pathname:'/play/'},Uint8Array,CustomEvent,
    setTimeout:(fn,delay)=>{schedules.push({fn,delay});return schedules.length;},clearTimeout(){},
    fetch:async(path,opts)=>{requests.push([path,opts]);return {ok:true,json:async()=>({site:7,total:4,room:opts.headers['X-Hibiki-Room-Active']==='1'?2:0})};}};
  runInNewContext(readFileSync('relay/online.js','utf8'),context);
  const event=(type,detail)=>window.dispatchEvent(Object.assign(new Event(type),{detail}));
  const host={},companion={};
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,1);assert.equal(schedules[0].delay,15000);
  assert.equal(badges.length,0); // boot screen is counted but has no overlay
  let titleCount=null;
  event('lb-game-view',{view:'menu',inWorld:false,onlineMenu:{kind:'title',setCount:v=>(titleCount=v,true)}});
  assert.equal(titleCount,7);assert.equal(badges.length,0);
  event('lb-game-view',{view:'menu',inWorld:false,onlineMenu:{kind:'multiplayer'}});
  assert.match(badges[0].textContent,/オンライン 7人/);
  event('lb-game-view',{view:'play',inWorld:true});assert.equal(requests.length,1);assert.equal(badges[0].hidden,true);
  event('lb-online-link',{active:true,link:host});
  event('lb-online-link',{active:true,link:companion});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,2);
  assert.match(badges[0].textContent,/このワールド 2人/);
  event('lb-online-link',{active:false,link:companion});assert.equal(requests.length,2);
  event('lb-game-view',{view:'menu',inWorld:false,onlineMenu:{kind:'multiplayer'}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.at(-1)[0],'/online-presence');
  assert.equal(requests.at(-1)[1].headers['X-Hibiki-Room-Active'],'0');
  assert.match(badges[0].textContent,/オンライン 7人$/);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(requests.at(-1)[0],'/online-leave');assert.equal(badges[0].hidden,true);
  schedules[0].fn();assert.equal(requests.length,4); // canceled page cannot poll

  // The landing page has the same counter without loading any game screen.
  const home=new EventTarget();home.crypto=window.crypto;
  runInNewContext(readFileSync('relay/online.js','utf8'),{...context,window:home,location:{pathname:'/'}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,5);assert.equal(requests.at(-1)[1].headers['X-Hibiki-Room-Active'],'0');
  assert.equal(badges.length,1); // home still counts without cluttering the page
});
test('shared direct guest publishes a link only after its data channel is connected',async()=>{
  class Channel extends EventTarget {
    send(){}
    close(){this.dispatchEvent(new Event('close'));}
  }
  class Peer extends EventTarget {
    createDataChannel(){return this.dc=new Channel();}
    setRemoteDescription(){return Promise.resolve();}
    close(){}
  }
  const window=new EventTarget();window.RTCPeerConnection=Peer;
  const context={window,EventTarget,Event,CustomEvent,MessageEvent,Uint8Array,
    setTimeout,clearTimeout,console:{info(){}}};
  runInNewContext(readFileSync('relay/transport.js','utf8'),context);
  const links=[];
  window.addEventListener('lb-online-link',e=>links.push(e.detail));
  const peer=new window.RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  peer.createDataChannel('lan');
  await peer.setRemoteDescription({type:'answer',sdp:'v=0\r\na=x-hibiki-route:'+'A'.repeat(32)+'\r\n'});
  assert.equal(links.length,0);
  peer.pc.dc.dispatchEvent(new Event('open'));
  assert.equal(links.length,1);assert.equal(links[0].active,true);
  peer.close();
  assert.equal(links.length,2);assert.equal(links[1].active,false);
  assert.equal(links[0].link,links[1].link);
});
