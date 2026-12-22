import test from 'node:test';
import assert from 'node:assert/strict';
import {OnlinePresence,onlineHandler} from '../relay/online.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const A='a'.repeat(32),B='b'.repeat(32),C='c'.repeat(32),D='d'.repeat(32);
function setup(){
  let now=0;const p=new OnlinePresence(()=>now),seq=new Map(),origin='https://test.example';
  function post(tab,browser,extra={},path='/online-presence',from=origin){
    const n=(seq.get(tab)||0)+1;seq.set(tab,n);
    const req={method:'POST',headers:{origin:from,'x-hibiki-presence':tab,'x-hibiki-browser':browser,
      'x-hibiki-presence-seq':String(n),'x-hibiki-invites':'1',...extra},resume(){}};
    const res={status:200,setHeader(){},writeHead(n){this.status=n;return this;},end(data){this.body=data&&JSON.parse(data);}};
    assert.equal(onlineHandler(p,origin,req,res,path),true);return res;
  }
  const action=(tab,browser,action,target)=>post(tab,browser,{'x-hibiki-invite-action':action,'x-hibiki-invite-target':target});
  const list=(tab,browser)=>post(tab,browser,{'x-hibiki-invite-list':'1'}).body;
  return {p,post,action,list,advance:ms=>{now+=ms;}};
}
test('anonymous invitations travel through heartbeat, can be accepted, cancelled, or declined',()=>{
  const s=setup();
  s.post(A,A);s.post(B,B);s.post(D,B);s.post(C,C);
  const roster=s.list(A,A);
  assert.equal(roster.site,3);assert.equal(roster.peers.length,2);
  assert.ok(roster.peers.every(x=>!([A,B,C,D].includes(x.id))));
  assert.equal(s.post(A,A).body.peers,undefined);
  const target=roster.peers[0].id;
  const sent=s.action(A,A,'send',target).body;
  const id=sent.invitations[0].id;
  assert.equal(sent.invitations[0].incoming,false);
  assert.equal(s.action(A,A,'send',target).body.inviteError,'already');
  const inbox=s.post(D,B).body.invitations;
  assert.equal(inbox[0].state,'pending');assert.equal(inbox[0].incoming,true);
  assert.equal(s.post(C,C).body.invitations,undefined);
  assert.equal(s.action(C,C,'accept',id).body.inviteError,'unavailable');
  assert.equal(s.action(A,A,'accept',id).body.inviteError,'unavailable');
  assert.equal(s.action(B,B,'ready',id).body.inviteError,'unavailable');
  assert.equal(s.action(B,B,'accept',id).body.invitations[0].state,'accepted');
  assert.equal(s.action(D,B,'decline',id).body.invitations[0].state,'declined');
  assert.equal(s.post(A,A).body.invitations[0].state,'declined');
  assert.equal(s.action(B,B,'ready',id).body.inviteError,'unavailable');
  assert.equal(s.action(A,A,'dismiss',id).body.invitations,undefined);
});
test('only a consenting recipient can see a live invite sender\'s hosted code after ready',()=>{
  const s=setup();
  s.p.authorize(A,'HOST123',true);
  s.post(A,A,{'x-hibiki-room-active':'1'});s.post(B,B);s.post(C,C);
  // Opening the list intentionally obtains a public alias, never the room code.
  const roster=s.list(B,B);assert.ok(!JSON.stringify(roster).includes('HOST123'));
  const target=s.list(A,A).peers[0].id;
  const sent=s.action(A,A,'send',target).body;const id=sent.invitations[0].id;
  assert.ok(!JSON.stringify(sent).includes('HOST123'));
  assert.equal(s.action(B,B,'accept',id).body.invitations[0].room,undefined);
  assert.equal(s.action(B,B,'ready',id).body.invitations[0].room,null); // sender's latest test ping marked room inactive
  s.post(A,A,{'x-hibiki-room-active':'1'});
  assert.equal(s.post(B,B).body.invitations[0].room,'HOST123');
  assert.ok(!JSON.stringify(s.post(C,C).body).includes('HOST123'));
  assert.equal(s.action(A,A,'dismiss',id).body.invitations,undefined);
  s.post(A,A,{'x-hibiki-room-active':'1'});
  assert.equal(s.post(B,B).body.invitations[0].room,'HOST123');
  s.p.authorize(A,'GUEST12',false);s.post(A,A,{'x-hibiki-room-active':'1'});
  assert.equal(s.post(B,B).body.invitations[0].room,null); // guest cannot disclose somebody else's room
  s.post(A,A,{},'/online-leave');
  assert.equal(s.post(B,B).body.invitations[0].room,undefined);
});
test('invitations reject forged or stale tab actions, cross-origin requests, and expire',()=>{
  const s=setup();s.post(A,A);s.post(B,B);
  const target=s.list(A,A).peers[0].id;
  assert.equal(s.action(C,C,'send',target).status,409);
  assert.equal(s.action(B,A,'send',target).status,409);
  assert.equal(s.post(A,A,{'x-hibiki-invite-action':'send','x-hibiki-invite-target':target},'/online-presence','https://evil.test').status,403);
  const id=s.action(A,A,'send',target).body.invitations[0].id;
  assert.equal(s.post(A,A,{'x-hibiki-presence-seq':'1','x-hibiki-invite-action':'cancel','x-hibiki-invite-target':id}).status,409);
  s.advance(300001);
  s.post(A,A);assert.equal(s.post(B,B).body.invitations[0].state,'expired');
  assert.equal(s.action(B,B,'accept',id).body.inviteError,'unavailable');
  s.advance(90001);s.post(A,A);
  assert.equal(s.post(B,B).body.invitations,undefined);
});

function ui(path='/play/'){
  class El extends EventTarget {
    constructor(tag){super();this.tag=tag;this.children=[];this.textContent='';}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(){}
    blur(){}
  }
  const window=new EventTarget(),body=new El('body'),head=new El('head');
  const document={body,head,createElement:tag=>new El(tag)};
  const requests=[],keys=[];
  window.addEventListener('lb-invite-request',e=>requests.push(e.detail));
  window.addEventListener('keydown',e=>keys.push(e.key));
  class Key extends Event{constructor(type,opts){super(type,opts);this.key=opts.key;this.keyCode=opts.keyCode;this.which=opts.which;}}
  runInNewContext(readFileSync('relay/invites.js','utf8'),{window,document,location:{pathname:path},CustomEvent,KeyboardEvent:Key});
  const root=body.children[0];
  const event=(type,detail)=>window.dispatchEvent(new CustomEvent(type,{detail}));
  const nodes=(el)=>[el,...el.children.flatMap(nodes)];
  const button=label=>nodes(root).find(el=>el.tag==='button'&&el.textContent===label);
  const click=label=>{const e=button(label);assert.ok(e,'missing '+label);assert.equal(e.disabled,false);e.onclick();};
  const update=detail=>event('lb-invite-update',{site:2,...detail});
  const view=detail=>event('lb-game-view',detail);
  return {requests,keys,root,button,click,update,view};
}
test('invite notification remains visible even during play and chat; no save on accept or decline',()=>{
  const g=ui(),invite={id:'one',peer:'ゲスト A',incoming:true,state:'pending'};
  g.view({inWorld:true,view:'play'});
  g.update({invitations:[invite]});
  assert.equal(g.root.hidden,false);
  g.view({inWorld:true,view:'chat'});
  assert.ok(g.button('やる'));assert.ok(g.button('やらない'));
  g.click('やる');assert.equal(g.requests.at(-1).action,'accept');assert.deepEqual(g.keys,[]);
  g.update({action:'accept',invitations:[{...invite,state:'accepted'}]});
  assert.ok(g.button('保存して終了'));assert.ok(g.button('やっぱやらない'));
  g.click('やっぱやらない');assert.equal(g.requests.at(-1).action,'decline');
  assert.deepEqual(g.keys,[]);
});
test('save invokes native pause only; readiness is sent only after the native title menu appears',()=>{
  const g=ui(),invite={id:'one',peer:'ゲスト A',incoming:true,state:'accepted'};
  g.view({inWorld:true,view:'play'});
  g.update({invitations:[invite]});g.click('保存して終了');
  assert.deepEqual(g.keys,['Escape']);assert.equal(g.requests.length,0);
  g.view({inWorld:true,view:'menu'});assert.equal(g.requests.length,0);
  g.view({inWorld:false,view:'menu'});assert.equal(g.requests.length,0);
  g.view({inWorld:false,view:'menu',onlineMenu:{kind:'title'}});
  assert.equal(g.requests.at(-1).action,'ready');
});
test('landing menu can invite and accept without game state or save',()=>{
  const g=ui('/');
  g.update({site:3});
  g.click('一緒に遊ぶ（2人）');assert.equal(g.requests.at(-1).list,true);
  g.update({site:3,peers:[{name:'ゲスト B',id:'public'}]});
  g.click('招待');assert.equal(g.requests.at(-1).action,'send');
  g.update({action:'send',invitations:[{id:'one',peer:'ゲスト A',incoming:true,state:'accepted'}]});
  g.click('保存して終了（保存不要）');assert.equal(g.requests.at(-1).action,'ready');
  assert.deepEqual(g.keys,[]);
});
test('opening the roster and sending requests reuse the online client, ordinary polls omit the list',async()=>{
  const s=setup();s.post(B,B);
  const window=new EventTarget();
  window.crypto={getRandomValues:v=>v.fill(10)};
  const document={createElement:()=>({style:{}}),body:{append(){}}};
  const requests=[],updates=[],schedules=[];
  window.addEventListener('lb-invite-update',e=>updates.push(e.detail));
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  runInNewContext(readFileSync('relay/online.js','utf8'),{
    window,document,location:{pathname:'/play/'},CustomEvent,Uint8Array,
    setTimeout:(fn,ms)=>{schedules.push([fn,ms]);return schedules.length;},clearTimeout(){},
    fetch:async(path,{headers})=>{
      requests.push(headers);
      const opts=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
      const res=s.post(opts['x-hibiki-presence'],opts['x-hibiki-browser'],opts,path);
      return {ok:res.status===200,json:async()=>res.body};
    }
  });
  await settle();
  assert.equal(requests.length,1);assert.equal(requests[0]['X-Hibiki-Invite-List'],undefined);
  assert.equal(schedules[0][1],15000);
  const request=detail=>window.dispatchEvent(new CustomEvent('lb-invite-request',{detail}));
  request({list:true});await settle();
  const recipient=updates.at(-1).peers[0].id;
  request({action:'send',target:recipient});await settle();
  assert.equal(s.post(B,B).body.invitations[0].state,'pending');
  assert.equal(requests.at(-1)['X-Hibiki-Invite-Action'],'send');
  request({list:false});schedules.at(-1)[0]();await settle();
  assert.equal(requests.at(-1)['X-Hibiki-Invite-List'],undefined);
  assert.equal(requests.at(-1)['X-Hibiki-Invite-Action'],undefined);
});
