import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../relay/chappy.js';
const c=globalThis.ChappyTest;
test('Eagler LAN login contains a normal offline player and preset skin/cape',()=>{
  const r=new c.Reader(c.loginPacket());
  assert.equal(r.u8(),0);assert.equal(r.vint(),0);assert.equal(r.string(),'Chappy');
  assert.equal(r.vint(),5);assert.equal(r.take(5)[0],1);
  assert.equal(r.vint(),5);assert.equal(r.take(5)[0],1);
});
test('signed Minecraft VarInt round trips and rejects truncation',()=>{
  for(const n of [0,1,127,128,255,16384,2147483647,-1,-2147483648])
    assert.equal(new c.Reader(c.vi(n)).vint(),n);
  assert.throws(()=>new c.Reader([128]).vint());
});
test('Japanese chat addresses the real speaker and handles stop before follow',()=>{
  assert.equal(c.intent('チャッピー ついてきて'),'follow');
  assert.equal(c.intent('チャッピー ついてこないで'),'stay');
  assert.equal(c.intent('Chappy 守って'),'guard');
  assert.equal(c.intent('チャッピー 木を集めて'),'wood');
  assert.deepEqual(c.playerChat(JSON.stringify({translate:'chat.type.text',with:[{text:'Host'},{text:'チャッピー'}]})),{name:'Host',message:'チャッピー'});
  assert.equal(c.playerChat(JSON.stringify({text:'A system message'})),null);
});
test('pathfinding respects a real wall, lava and unloaded terrain',()=>{
  const world=new c.World(),raw=new Uint8Array(8192),v=new DataView(raw.buffer);
  for(let x=0;x<16;x++)for(let z=0;z<16;z++)v.setUint16((z*16+x)*2,1<<4,true);
  world.load(0,0,1,raw,true);
  for(let z=1;z<7;z++)world.change(4,1,z,1<<4);
  world.change(1,1,1,11<<4);
  const route=c.route(world,{x:2.5,y:1,z:3.5},{x:9.5,y:1,z:3.5});
  assert.ok(route.some(p=>p.x>4.5));
  assert.ok(route.every(p=>world.stand(Math.floor(p.x),p.y,Math.floor(p.z))));
  assert.equal(world.stand(-1,1,1),false);
  assert.equal(world.stand(1,1,1),false);
  assert.equal(world.stand(4,1,3),false);
});
test('position packets use double precision and real on-ground flag',()=>{
  const r=new c.Reader(c.posPacket({x:-1.5,y:64,z:2.75,yaw:90,pitch:-10},false));
  assert.equal(r.u8(),0);assert.equal(r.vint(),6);
  assert.equal(r.f64(),-1.5);assert.equal(r.f64(),64);assert.equal(r.f64(),2.75);
  assert.equal(r.f32(),90);assert.equal(r.f32(),-10);assert.equal(r.u8(),0);
});

test('First in-world chat asks for command preference; only the selected host can decide',async()=>{
  const bot=new c.Companion('ABCDEFG','Host',()=>{});
  const sent=[];bot.send=p=>sent.push(p);bot.state='loading';
  try{
    await bot.receive(c.packet(8,c.posPacket({x:8.5,y:64,z:8.5},false).subarray(2)));
    const chats=()=>sent.filter(p=>p[1]===1).map(p=>{const r=new c.Reader(p);r.u8();r.vint();return r.string();});
    assert.match(chats()[0],/コマンドあり・なし/);
    bot.lastSay=0;bot.chat({name:'Guest',message:'あり'});assert.equal(bot.commands,null);
    bot.lastSay=0;bot.chat({name:'Host',message:'チャッピー ついてきて'});assert.equal(bot.mode,'stay');
    bot.lastSay=0;bot.chat({name:'Host',message:'なし'});assert.equal(bot.commands,false);
    assert.equal(bot.command('/setblock 1 2 3 minecraft:air 0 destroy'),false);
    bot.lastSay=0;bot.chat({name:'Guest',message:'コマンドあり'});assert.equal(bot.commands,false);
    bot.lastSay=0;bot.chat({name:'Host',message:'コマンドあり'});assert.equal(bot.commands,true);
    assert.equal(bot.command('/op Chappy'),false);
  }finally{bot.stop();}
});
function workWorld(){
  const world=new c.World(),raw=new Uint8Array(8192),v=new DataView(raw.buffer);
  for(let x=0;x<16;x++)for(let z=0;z<16;z++)v.setUint16((15*256+z*16+x)*2,1<<4,true);
  world.load(0,0,1<<3,raw,true);return world;
}
test('Work plans preserve doorways, chests, lava and the supporting floor',()=>{
  const w=workWorld(),center={x:8.5,y:64,z:8.5};
  w.change(8,64,9,3<<4);w.change(9,64,9,54<<4);w.change(10,64,9,11<<4);
  const flat=c.makeJob(w,'flatten',center,5);
  assert.ok(flat.tasks.some(t=>t.op==='dig'&&t.x===8&&t.z===9));
  assert.ok(!flat.tasks.some(t=>t.x===9&&t.z===9||t.x===10&&t.z===9));
  assert.ok(flat.tasks.every(t=>t.op!=='dig'||t.y>=64));
  w.change(8,64,9,0);w.change(9,64,9,0);w.change(10,64,9,0);
  const house=c.makeJob(w,'house',center,5);
  assert.equal(house.total,55);
  assert.ok(!house.tasks.some(t=>t.x===8&&t.z===10&&t.y<66));
});
test('Normal work sends digging packets and counts only confirmed block changes',()=>{
  const b=new c.Companion('ABCDEFG','Host',()=>{});b.world=workWorld();
  b.state='playing';b.commands=false;b.position={x:8.5,y:64,z:8.5};b.mode='work';
  const sent=[];b.send=p=>sent.push(p);
  const task={op:'dig',x:9,y:64,z:8,expected:3,attempts:0};
  b.world.change(9,64,8,3<<4);
  b.job={kind:'flatten',label:'整地',tasks:[task],total:1,done:0,skipped:0,material:3};
  b.workTick();assert.equal(b.workAction.phase,'dig');
  assert.ok(sent.some(p=>p[1]===7&&p[2]===0));
  assert.equal(b.job.done,0);b.workAction.finishAt=0;b.workTick();
  assert.ok(sent.some(p=>p[1]===7&&p[2]===2));assert.equal(b.job.done,0);
  assert.ok(!sent.some(p=>p[1]===1));
  b.world.change(9,64,8,0);b.workTick();assert.equal(b.job.done,1);
});
test('Command mode uses bounded setblock and confirms changes from server',()=>{
  const b=new c.Companion('ABCDEFG','Host',()=>{});b.world=workWorld();
  b.state='playing';b.commands=true;b.position={x:8.5,y:64,z:8.5};b.mode='work';
  const sent=[];b.send=p=>sent.push(p);
  b.world.change(9,64,8,3<<4);
  b.job={kind:'flatten',label:'整地',tasks:[{op:'dig',x:9,y:64,z:8,expected:3,attempts:0}],total:1,done:0,skipped:0,material:3};
  b.workTick();assert.equal(b.workAction.phase,'command');assert.equal(b.job.done,0);
  const p=new c.Reader(sent[0]);p.u8();assert.equal(p.vint(),1);
  assert.equal(p.string(),'/setblock 9 64 8 minecraft:air 0 destroy');
  b.world.change(9,64,8,0);b.workTick();assert.equal(b.job.done,1);
});
test('Placement packet preserves the actual inventory slot and signed coordinates',()=>{
  const slot=c.readSlot(new c.Reader([0,5,32,0,0,0]));
  assert.equal(slot.id,5);assert.equal(slot.count,32);
  const p=new c.Reader(c.placePacket({x:-28,y:74,z:-234},1,slot));
  assert.equal(p.u8(),0);assert.equal(p.vint(),8);assert.deepEqual(p.position(),{x:-28,y:74,z:-234});
  assert.equal(p.u8(),1);assert.deepEqual(c.readSlot(p),slot);
});

test('Inventory swaps require an acknowledged transaction and preserve real stacks',()=>{
  const bot=new c.Companion('ABCDEFG','Host',()=>{}),sent=[];
  bot.send=p=>sent.push(p);bot.state='playing';
  const log=c.readSlot(new c.Reader([0,17,8,0,0,0]));
  bot.setInv(9,log);
  assert.ok(bot.swapToHotbar(s=>s.id===17));
  assert.equal(bot.inventory[36],null);
  const action=bot.invPending.action;
  bot.inventoryAck((action+1)&65535,true);assert.equal(bot.inventory[36],null);
  bot.inventoryAck(action,true);assert.equal(bot.inventory[9],null);assert.deepEqual(bot.inventory[36],log);
});
test('Crafting planks takes actual server output and consumes one log',()=>{
  const bot=new c.Companion('ABCDEFG','Host',()=>{}),sent=[];
  bot.send=p=>sent.push(p);bot.state='playing';
  bot.setInv(9,c.readSlot(new c.Reader([0,17,8,0,0,0])));
  assert.ok(bot.beginCraft('planks'));
  for(let i=0;i<3;i++){bot.inventoryTick();assert.ok(bot.invPending);bot.inventoryAck(bot.invPending.action,true);}
  assert.equal(bot.inventory[9].count,7);assert.equal(bot.inventory[1].count,1);
  assert.equal(bot.cursor,null);
  bot.inventoryTick();assert.equal(bot.invPending,null);
  const output=c.readSlot(new c.Reader([0,5,4,0,0,0]));
  bot.setInv(0,output);bot.inventoryTick();
  bot.inventoryTick();assert.ok(bot.invPending);bot.inventoryAck(bot.invPending.action,true);
  assert.equal(bot.inventory[1],null);assert.deepEqual(bot.cursor,output);
  bot.inventoryTick();bot.inventoryAck(bot.invPending.action,true);bot.inventoryTick();
  assert.equal(bot.craft,null);assert.equal(bot.cursor,null);assert.deepEqual(bot.inventory[36],output);
});
test('Food use is a regular held-item packet and waits for server health/inventory changes',()=>{
  const bot=new c.Companion('ABCDEFG','Host',()=>{}),sent=[];
  bot.send=p=>sent.push(p);bot.state='playing';bot.gameMode=0;bot.food=12;
  bot.setInv(36,c.readSlot(new c.Reader([1,41,2,0,0,0])));
  assert.ok(bot.eatTick());assert.equal(bot.food,12);assert.ok(sent.some(p=>p[1]===8));
  bot.food=17;assert.equal(bot.eatTick(),false);assert.equal(bot.eating,null);
});
test('Autonomous survival is opt-in; only the host can enable it and stop disables it',()=>{
  const bot=new c.Companion('ABCDEFG','Host',()=>{});bot.send=()=>{};bot.state='playing';bot.commands=false;
  bot.chat({name:'Other',message:'チャッピー 自立して'});assert.equal(bot.auto,false);
  bot.chat({name:'Host',message:'チャッピー 自立して'});assert.equal(bot.auto,true);assert.equal(bot.mode,'auto');
  bot.chat({name:'Host',message:'チャッピー 待って'});assert.equal(bot.auto,false);assert.equal(bot.mode,'stay');
});
test('Building requests reject unsupported sizes, negations and information-only questions',()=>{
  const w=workWorld(),center={x:8.5,y:64,z:8.5};
  assert.equal(c.workSize('１３×１３の家'),13);
  assert.ok(c.makeJob(w,'house',center,c.workSize('25×25')).error);
  assert.ok(c.makeJob(w,'house',center,c.workSize('5×7')).error);
  assert.equal(c.intent('チャッピー 整地できる？'),'help');
  assert.equal(c.intent('チャッピー 建築しないで'),'stay');
  assert.equal(c.intent('チャッピー 板材を作って'),'craft');
  const j=c.makeJob(w,'house',center,7,'窓付きの豪華な家');
  assert.ok(j.total>80);assert.ok(j.tasks.some(t=>t.material===17));
  assert.ok(j.tasks.some(t=>t.y===68));
});

test('Emergency disable and non-play pages leave WebSocket completely untouched',()=>{
  const source=readFileSync(new URL('../relay/chappy.js',import.meta.url),'utf8');
  for(const location of [{pathname:'/play/',search:'?chappy=0'},{pathname:'/',search:''}]){
    const window={};
    Object.defineProperty(window,'WebSocket',{get(){throw Error('Disabled mode touched WebSocket');},set(){throw Error('Disabled mode changed WebSocket');}});
    runInNewContext(source,{window,location,URLSearchParams});
  }
});

test('Normal launcher observes only the host handshake and never connects Chappy without a click',async()=>{
  const source=readFileSync(new URL('../relay/chappy.js',import.meta.url),'utf8');
  const sockets=[],roots=[],sent=[];
  class Socket {
    constructor(url){this.url=url;this.readyState=1;this.events=new Map();sockets.push(this);}
    addEventListener(type,fn,options={}){const list=this.events.get(type)||[];list.push({fn,once:options.once});this.events.set(type,list);}
    async emit(type,event={}){const list=[...(this.events.get(type)||[])];this.events.set(type,list.filter(x=>!x.once));for(const {fn} of list)await fn(event);}
    send(data){sent.push(data);}
  }
  function element(tag){return {tag,style:{},children:[],hidden:false,append(...children){this.children.push(...children);},addEventListener(){}};}
  const window={WebSocket:Socket,addEventListener(){}};
  const document={createElement:element,body:{append(el){roots.push(el);}}};
  const location={pathname:'/play/',search:'',protocol:'https:',host:'example.test',href:'https://example.test/play/'};
  runInNewContext(source,{window,document,location,URL,URLSearchParams,TextEncoder,TextDecoder,Blob,localStorage:{getItem(){return '';}},console});
  assert.equal(sockets.length,0);assert.equal(roots.length,0);
  const other=new window.WebSocket('wss://other.test/relay/');
  assert.equal(other.events.size,0);
  const guest=new window.WebSocket('wss://example.test/relay/');
  const hostFrame=Uint8Array.from([0,1,1,7,65,66,67,68,69,70,71]).buffer;
  await guest.emit('message',{data:Uint8Array.from([0,2,1,7,65,66,67,68,69,70,71]).buffer});
  await guest.emit('message',{data:hostFrame});
  assert.equal(roots.length,0);
  const host=new window.WebSocket('wss://example.test/relay/');
  await host.emit('message',{data:hostFrame});
  assert.equal(roots.length,1);
  assert.equal(roots[0].children[0].hidden,false);
  assert.equal(roots[0].children[1].hidden,true);
  assert.equal(sockets.length,3);assert.equal(sent.length,0);
  host.readyState=3;await host.emit('close');
  assert.equal(roots[0].children[0].hidden,true);
  const next=new window.WebSocket('wss://example.test/relay/');
  await next.emit('message',{data:hostFrame});
  assert.equal(roots.length,1);assert.equal(roots[0].children[0].hidden,false);
  assert.equal(sent.length,0);
});

test('Plain host orders are remembered before preference and run after selecting no commands',()=>{
  const b=new c.Companion('ABCDEFG','Host',()=>{}),sent=[];
  b.state='playing';b.position={x:8.5,y:64,z:8.5,yaw:0,pitch:89};b.send=p=>sent.push(p);
  b.chat({name:'Host',message:'ついてきて'});
  assert.equal(b.pendingRequest.message,'ついてきて');
  assert.equal(b.mode,'stay');
  b.lastSay=0;b.chat({name:'Host',message:'なし'});
  assert.equal(b.pendingRequest,null);assert.equal(b.mode,'follow');assert.equal(b.commands,false);
  b.lastSay=0;b.flushChat();
  assert.ok(sent.filter(p=>p[1]===1).some(p=>{const r=new c.Reader(p);r.u8();r.vint();return r.string().includes('ついていく');}));
});
test('Rapid chat replies are queued and delivered rather than discarded',()=>{
  const b=new c.Companion('ABCDEFG','Host',()=>{}),sent=[];
  b.state='playing';b.commands=false;b.send=p=>sent.push(p);
  b.chat({name:'Host',message:'こんにちは'});
  b.chat({name:'Host',message:'体力'});
  b.chat({name:'Host',message:'ありがとう'});
  assert.equal(sent.length,1);assert.equal(b.chatQueue.length,2);
  b.lastSay=0;b.flushChat();b.lastSay=0;b.flushChat();
  assert.equal(sent.length,3);assert.equal(b.chatQueue.length,0);
});
test('Chappy lifts its head and faces the owner even when waiting for the command choice',()=>{
  const b=new c.Companion('ABCDEFG','Host',()=>{});
  b.state='playing';b.position={x:8.5,y:64,z:8.5,yaw:0,pitch:89};b.send=()=>{};
  b.players.set('uuid','Host');b.entities.set(1,{uuid:'uuid',x:13.5,y:64,z:8.5});
  for(let i=0;i<10;i++)b.tick();
  assert.equal(b.position.pitch,0);assert.equal(b.position.yaw,-90);
  assert.equal(c.intent('こっち向いて'),'look');
  b.entities.clear();b.position.pitch=60;b.idleLook();assert.ok(b.position.pitch<60);
});
test('Nested player chat works while other players still cannot start work',()=>{
  assert.deepEqual(c.playerChat(JSON.stringify({text:'',extra:[{translate:'chat.type.text',with:[{text:'Host',color:'green'},{text:'木を切って'}]}]})),{name:'Host',message:'木を切って'});
  const b=new c.Companion('ABCDEFG','Host',()=>{});b.state='playing';b.commands=false;b.send=()=>{};
  b.chat({name:'Guest',message:'チャッピー 自立して'});assert.equal(b.auto,false);
  b.chat({name:'Host',message:'自立して'});assert.equal(b.auto,true);
});

function helper(commands=true){
  const b=new c.Companion('ABCDEFG','Host',()=>{});
  b.world=workWorld();b.state='playing';b.commands=commands;
  b.position={x:5.5,y:64,z:7.5,yaw:180,pitch:0};
  b.players.set('uuid','Host');b.entities.set(1,{uuid:'uuid',x:8.5,y:64,z:8.5,yaw:0,pitch:45});
  const sent=[];b.send=p=>sent.push(p);
  const chat=(message,name='Host')=>{b.lastSay=0;b.chat({name,message});};
  const lines=()=>sent.filter(p=>p[1]===1).map(p=>{const r=new c.Reader(p);r.u8();r.vint();return r.string();});
  const commandsSent=()=>lines().filter(x=>x.startsWith('/'));
  return {b,chat,lines,commandsSent};
}
function int32(n){const a=new ArrayBuffer(4);new DataView(a).setInt32(0,n);return new Uint8Array(a);}
function absoluteMove(id,x,y,z,yaw=0,pitch=0){
  return c.packet(0x18,c.vi(id),int32(x*32),int32(y*32),int32(z*32),yaw,pitch,1);
}
test('Owner yaw and pitch come from spawn, look, move-look, head and absolute packets',async()=>{
  const {b}=helper();
  b.players.set('00'.repeat(16),'Host');b.entities.clear();
  await b.receive(c.packet(12,1,new Uint8Array(16),int32(272),int32(2048),int32(272),64,32,0,0,127));
  const owner=b.ownerEntity();
  assert.equal(owner.yaw,90);assert.equal(owner.pitch,45);
  await b.receive(c.packet(0x16,1,192,0,1));assert.equal(owner.yaw,-90);assert.equal(owner.pitch,0);
  await b.receive(c.packet(0x17,1,32,0,224,128,192,1));assert.equal(owner.x,9.5);assert.equal(owner.z,7.5);assert.equal(owner.pitch,-90);
  await b.receive(c.packet(0x19,1,64));assert.equal(owner.yaw,90);
  await b.receive(absoluteMove(1,9.5,64,7.5,0,32));assert.equal(owner.yaw,0);assert.equal(owner.pitch,45);
  assert.equal(b.tpPending,null);
});
test('Teleport works only in follow mode, to a verified safe cell and only once',async()=>{
  const {b,chat,commandsSent}=helper();
  chat('目の前に石の家を建てて');
  await b.receive(absoluteMove(1,3,64,8));
  assert.equal(b.tpPending,null);assert.equal(b.mode,'work');
  chat('止めて');chat('ついてきて');
  b.entities.set(2,{uuid:'other',x:8,y:64,z:8});b.players.set('other','Guest');
  await b.receive(absoluteMove(2,300,70,40));assert.equal(b.tpPending,null);
  assert.equal(b.command('/tp Host'),false);assert.equal(b.command('/tp 7 64 8'),false);
  assert.equal(b.command('/setblock 0 64 5 minecraft:air 0 destroy'),false);
  b.world.change(9,63,8,11<<4);b.world.change(7,64,8,1<<4);
  await b.receive(absoluteMove(1,8.5,64,8.5,64,0));
  b.tpPending.created-=500;b.lastSay=0;
  const old={...b.position};
  b.tick();b.tick();
  assert.deepEqual(commandsSent(),['/tp 8 64 9']);assert.deepEqual(b.position,old);
  b.entities.clear();
  await b.receive(c.packet(8,c.posPacket({x:8.5,y:64,z:9.5,yaw:0,pitch:0},false).subarray(2)));
  assert.equal(b.tpPending,null);assert.equal(b.position.z,9.5);
  assert.equal(b.ownerEntity().yaw,90);assert.equal(b.ownerEntity().z,8.5);
});
test('The host worker must supply real terrain before an out-of-range TP',()=>{
  const {b,chat,commandsSent}=helper();b.entities.clear();chat('ついてきて');b.lastSay=0;
  let onMessage;
  c.observeLocalPlayer({addEventListener(type,fn){onMessage=fn;}},()=>b);
  const send=(packet,ch='~!LOCAL_PLAYER')=>onMessage({data:{ch,dat:packet.buffer}});
  const login=name=>c.bytes(2,c.str('20030011-1111-1111-1111-111111111111'),c.str(name));
  const move=c.bytes(8,c.posPacket({x:9000.5,y:64,z:10.5},false).subarray(2));
  send(login('Friend'));send(move);send(login('Host'));send(move,'another-channel');
  b.tpTick();assert.deepEqual(commandsSent(),[]);
  send(move);send(move);b.tpPending.created-=500;b.tpTick();assert.deepEqual(commandsSent(),[]);
  const floor=new Uint16Array(4096);floor.fill(1<<4,3840);
  send(c.bytes(0x21,int32(562),int32(0),1,[0,8],c.vi(8192),new Uint8Array(floor.buffer)));
  b.tpTick();assert.deepEqual(commandsSent(),['/tp 9001 64 10']);
  b.systemChat(JSON.stringify({translate:'commands.generic.permission'}));assert.equal(b.tpPending,null);
  assert.equal(b.tpDenied,true);
});
test('No automatic TP during idle, normal movement, commands off, or on an untrusted notification',async()=>{
  for(const pref of [false,null,true]){
    const {b,chat,commandsSent}=helper(pref);
    if(pref===false)chat('ついてきて');
    await b.receive(absoluteMove(1,12.75,64,8.5));b.tick();
    chat('チャッピー こっちにTPして','Other');b.tick();
    assert.deepEqual(commandsSent(),[]);assert.equal(b.tpPending,null);
  }
  const {b,chat,commandsSent}=helper();
  chat('ついてきて');await b.receive(absoluteMove(1,8.625,64,8.5));
  b.systemChat(JSON.stringify({translate:'chat.type.admin',with:['Host',{translate:'commands.tp.success',with:['Other','Host']}]}));
  chat('Teleported Host to 10','Other');b.tick();assert.deepEqual(commandsSent(),[]);
  await b.receive(absoluteMove(1,1,64,1));assert.ok(b.tpPending);
  chat('止めて');b.tick();assert.equal(b.tpPending,null);assert.deepEqual(commandsSent(),[]);
});
test('One block in front or steps to either side are relative to the owner, not Chappy',()=>{
  for(const [yaw,x,z,rx,rz] of [[0,8,9,5,8],[90,7,8,8,5],[180,8,7,11,8],[-90,9,8,8,11]]){
    const {b,chat}=helper();b.ownerEntity().yaw=yaw;
    chat('自分の目の前に作業台置いて');
    assert.deepEqual(b.job.center,{x,y:64,z});assert.equal(b.job.material,58);
    chat('俺の右に３マスの所にガラス置いて');
    assert.deepEqual(b.job.center,{x:rx,y:64,z:rz});assert.equal(b.job.material,20);
    chat('左に3マスの場所に松明を立てて');
    assert.deepEqual(b.job.center,{x:16-rx,y:64,z:16-rz});assert.equal(b.job.material,50);
  }
});
test('Sight finds the first block and distinguishes the near face from the top',()=>{
  const {b,chat}=helper();b.ownerEntity().pitch=0;b.world.change(8,65,11,1<<4);
  chat('見てるところに石を置いて');assert.deepEqual(b.job.center,{x:8,y:65,z:10});
  chat('今見ているブロックの上に作業台を置いて');assert.deepEqual(b.job.center,{x:8,y:66,z:11});
  b.world.change(8,65,11,0);b.cancelWork();chat('あそこに家建てて');assert.equal(b.job,null);
});
test('Absolute and relative coordinates parse independently of dimensions, invalid coordinates never fall back to feet',()=>{
  const {b,chat}=helper();
  assert.deepEqual(c.locate(b.world,null,'座標 Ｘ：－１５ Ｙ：６３ Ｚ：－２９ に石を置いて','place',5).center,{x:-15,y:63,z:-29});
  chat('座標 4,64,5 にチェストを置いて');assert.deepEqual(b.job.center,{x:4,y:64,z:5});
  chat('~2 ~ ~-2 に丸石を置いて');assert.deepEqual(b.job.center,{x:10,y:64,z:6});
  for(const bad of ['座標10 64に家を建てて','0,500,0に家を建てて','500 64 500に家を建てて','1.3 64 5に石を置いて']){
    b.cancelWork();chat(bad);assert.equal(b.job,null,bad);
  }
});
test('Conversational preview uses terrain and counts, then carries forward the original site and dimensions',()=>{
  const {b,chat,lines,commandsSent}=helper();
  chat('僕の右に3マスのところに石の家建てられる？');
  assert.match(lines().at(-1),/石55個/);assert.equal(b.job,null);
  b.ownerEntity().yaw=180;
  chat('チャッピー じゃあガラスでお願い','Guest');assert.equal(b.job,null);
  chat('じゃあレンガでお願い');
  assert.equal(b.job.material,45);assert.equal(b.job.total,55);
  assert.deepEqual(b.job.center,{x:5,y:64,z:8});
  b.lastSay=0;b.workTick();assert.match(commandsSent()[0],/minecraft:brick_block 0 keep$/);
});
test('Ask only for missing detail, preserve original view between messages, clear draft on stop',()=>{
  const {b,chat,lines}=helper();
  chat('目の前に何か置いてくれる？');assert.equal(b.job,null);assert.match(lines().at(-1),/何を置/);
  b.ownerEntity().yaw=180;chat('チェスト');assert.equal(b.job.material,54);assert.equal(b.job.center.z,9);
  b.cancelWork();chat('自分の目の前');chat('石の家');assert.equal(b.job.material,1);assert.equal(b.job.center.z,5);
  b.cancelWork();chat('目の前に置いて');chat('やめて');chat('石');assert.equal(b.job,null);
});
test('Actual preparation precedes a new plan, rechecks obstacles, and does not claim premature completion',()=>{
  const {b,chat}=helper();
  b.world.change(7,64,11,3<<4);
  chat('僕の目の前を整地してから石の家を建てて');
  assert.equal(b.job.kind,'flatten');assert.equal(b.job.then.kind,'house');
  b.lastSay=0;b.workTick();b.world.change(7,64,11,0);b.workTick();
  assert.equal(b.job.kind,'house');assert.equal(b.job.total,55);
  assert.equal(b.job.center.z,11);assert.equal(b.job.material,1);
});
test('No silent material substitution and no execution of questions or negative chat',()=>{
  const {b,chat,commandsSent,lines}=helper(false);
  for(const msg of ['目の前に石を置かないで','木の家は好き？','石の家を作れる？','今どこ？','今僕の座標は？','家を壊して','目の前を整地しないで']){
    chat(msg);assert.equal(b.job,null,msg);
  }
  b.setInv(36,c.readSlot(new c.Reader([0,5,32,0,0,0])));
  chat('僕の目の前に石を置いて');b.workTick();
  assert.equal(b.job.paused,true);assert.match(b.job.reason,/石があと1個必要/g);assert.deepEqual(commandsSent(),[]);
  chat('なんで？');assert.match(lines().at(-1),/石があと1個必要/g);
});
test('Adaptive plan chooses a size that fits resources and refuses to build into a protected block',()=>{
  const {b,chat}=helper(false);
  b.setInv(36,c.readSlot(new c.Reader([0,5,32,0,0,0])));
  chat('ここに手持ちの板材でできるだけ大きい家を建てて');
  assert.equal(b.job.size,3);assert.equal(b.job.total,23);b.cancelWork();
  b.world.change(8,64,9,54<<4);chat('自分の目の前に家を建てて');assert.equal(b.job,null);
});
test('Optional model is local-only, never auto-downloads and can preview but cannot send commands',async t=>{
  const {b,commandsSent,lines,chat}=helper();
  const old=Object.getOwnPropertyDescriptor(globalThis,'LanguageModel');
  t.after(()=>{if(old)Object.defineProperty(globalThis,'LanguageModel',old);else delete globalThis.LanguageModel;});
  let created=0,answer;
  globalThis.LanguageModel={availability:async()=>'downloadable',create:async()=>{created++;return {prompt:async()=>JSON.stringify(answer),destroy(){}};}};
  await b.converse('試験','返事');assert.equal(created,0);assert.equal(lines().at(-1),'返事');
  globalThis.LanguageModel.availability=async()=>'available';
  answer={reply:'/tp Other',proposal:'/tp Other'};b.lastSay=0;
  await b.converse('試験','返事');assert.deepEqual(commandsSent(),[]);
  answer={reply:'',proposal:'目の前に石の家を建てて'};b.lastSay=0;
  await b.converse('雨をしのげるものがほしい','返事');
  assert.equal(b.job,null);assert.equal(b.draft.kind,'house');assert.deepEqual(commandsSent(),[]);
  chat('じゃあお願い');assert.equal(b.job.material,1);
});
test('Site survey suggests a feasible footprint and follows up without a menu',()=>{
  const {b,chat,lines}=helper();
  b.world.change(5,64,5,54<<4);
  chat('ここに何か建てられる？');assert.match(lines().at(-1),/5×5/);assert.equal(b.job,null);
  chat('じゃあ石でお願い');assert.equal(b.job.size,5);assert.equal(b.job.material,1);
});
test('Plain consent keeps the original orientation and chat about a block is not a request',()=>{
  const {b,chat}=helper(null);
  chat('自分の目の前に作業台を置いて');b.ownerEntity().yaw=-90;chat('使っていいよ');
  assert.equal(b.commands,true);assert.equal(b.job.center.z,9);b.cancelWork();
  chat('目の前に石があるよ');assert.equal(b.job,null);
  chat('僕の右に3マスのところにチェスト');assert.equal(b.job.material,54);
});
test('Explicit and remembered locations take priority over a deictic word, and asking why does not stop work',()=>{
  const {b,chat}=helper();
  chat('自分の右に3マス、そこに木で家を建てて');
  assert.deepEqual(b.job.center,{x:5,y:64,z:8});
  chat('なんで止まってる？');assert.equal(b.mode,'work');assert.equal(b.halted,false);
  b.cancelWork();chat('4 64 12');chat('そこにガラスを置いて');
  assert.deepEqual(b.job.center,{x:4,y:64,z:12});
});

test('A topic match alone cannot start work, enable automation or arm a later yes',()=>{
  for(const pref of [null,false,true]){
    for(const message of ['昨日は13×13を整地した','ここ、あとでみんなで整地しよう','サバイバル楽しいな',
      '明日ここを整地してね','チャッピー「ここを整地して」って言われた？','整地してほしかったな',
      '明日自立して','自立サバイバル楽しい','家を建ててくれたね','自立','サバイバル','ここに石がある',
      '作業を再開するの？','サバイバルしてみたいな','さっきは木を切ってくれたね']){
      const {b,chat,commandsSent}=helper(pref);b.world.change(9,64,8,3<<4);
      chat(message);chat('はい');b.tick();
      assert.equal(b.job,null,message);assert.equal(b.auto,false,message);assert.equal(b.mode,'stay',message);
      assert.equal(b.pendingRequest,null,message);assert.deepEqual(commandsSent(),[],message);
    }
  }
});
test('An explicit flatten order is bounded, reports progress, and stop invalidates all queued steps',()=>{
  for(const commands of [false,true]){
    const {b,chat,commandsSent}=helper(commands);
    for(const x of [2,7,11,14,15])b.world.change(x,64,9,3<<4);
    chat('ここを13×13で整地して');assert.equal(b.job.total,4);assert.ok(b.job.tasks.every(t=>t.x<=14&&t.x>=2));
    b.lastSay=0;b.workTick();const t=b.job.tasks[0];assert.ok(b.workAction);
    assert.equal(b.job.done,0);b.world.change(t.x,t.y,t.z,0);b.workTick();assert.equal(b.job.done,1);
    chat('止めて');assert.equal(b.job,null);assert.equal(b.mode,'stay');assert.equal(b.workAction,null);
    chat('再開');chat('うん');for(let i=0;i<30;i++)b.tick();
    assert.equal(b.job,null);assert.equal(b.auto,false);assert.equal(commandsSent().length,commands?1:0);
  }
});
test('Dangerous excavation requires an owner confirmation for the same actual scope',()=>{
  const {b,chat,commandsSent,lines}=helper();
  for(let x=6;x<=10;x++)for(let z=6;z<=10;z++)b.world.change(x,64,z,3<<4);
  chat('ここを5×5で掘って');assert.equal(b.job,null);assert.match(lines().at(-1),/6 64 6.*10 64 10.*25個/);
  chat('チャッピー、はい','Guest');assert.equal(b.job,null);assert.ok(b.confirmation);
  b.world.change(6,64,6,0);chat('実行して');assert.ok(b.confirmation);assert.equal(b.job,null);
  chat('止めて');chat('はい');assert.equal(b.job,null);assert.deepEqual(commandsSent(),[]);
  chat('ここを5×5で掘って');chat('その範囲でお願い');assert.equal(b.job.total,24);
});
test('Unresolved dig asks a single question. A complete material check precedes the first action',()=>{
  const {b,chat,lines,commandsSent}=helper(false);b.ownerEntity().pitch=0;
  chat('そこ掘って');assert.equal(b.job,null);assert.equal((lines().at(-1).match(/？/g)||[]).length,1);
  chat('止めて');chat('ここに家建てられる？');assert.equal(b.job,null);
  b.setInv(36,c.readSlot(new c.Reader([0,45,11,0,0,0])));
  b.setInv(37,c.readSlot(new c.Reader([0,5,64,0,0,0])));
  chat('じゃあレンガでお願い');assert.ok(b.job.paused);assert.match(b.job.reason,/レンガがあと44個/);
  assert.equal(b.job.done,0);assert.deepEqual(commandsSent(),[]);
});

test('Chat attribution and text about a request never authorize work',()=>{
  assert.equal(c.playerChat(JSON.stringify({text:'<Host> ここを整地して'})),null);
  const {b,chat}=helper();
  for(const message of ['整地の話をして','整地の説明して','家を建てるのを想像して','ここを13×13×5で掘って','掘るなら明日お願い']){
    chat(message);assert.equal(b.job,null,message);
  }
  chat('チャッピー ついてきて','Guest');chat('チャッピー コマンドなし','Guest');
  assert.equal(b.mode,'stay');assert.equal(b.commands,true);
  chat('ここに家建てられる？');chat('ここ、あとでみんなで整地しよう');chat('じゃあお願い');
  assert.equal(b.job,null);
});
test('A combined order reserves all bricks before digging any soil',()=>{
  const {b,chat}=helper(false);
  b.world.change(7,64,9,3<<4);
  b.setInv(36,c.readSlot(new c.Reader([0,45,50,0,0,0])));
  chat('ここを整地してからレンガの家を建てて');
  assert.equal(b.job.paused,true);assert.match(b.job.reason,/レンガがあと5個/);
  b.tick();assert.equal(b.world.block(7,64,9),3);assert.equal(b.workAction,null);
  chat('止めて');assert.equal(b.job,null);
});
test('Checking the pickaxe and rechecking the targeted ore on resume',()=>{
  const {b,chat}=helper(false);
  b.world.change(8,64,9,56<<4);
  chat('目の前のダイヤ鉱石を掘って');assert.ok(b.job?.paused);assert.match(b.job.reason,/鉄以上.*ツルハシ/);
  b.setInv(36,c.readSlot(new c.Reader([1,1,1,0,0,0])));
  b.world.change(8,64,9,54<<4);chat('再開');assert.equal(b.job.paused,true);assert.equal(b.workAction,null);
});
test('Only explicit autonomy permits gathering and danger interrupts food and inventory first',()=>{
  const {b,chat}=helper(false);
  const calls=[];b.gameMode=0;b.food=9;
  b.eatTick=()=>{calls.push('eat');return true};
  b.inventoryTick=()=>{calls.push('inventory');return false};
  b.entities.set(10,{mob:50,x:5.5,y:64,z:8.5});
  chat('自立サバイバルを始めて');assert.equal(b.auto,true);b.tick();assert.deepEqual(calls,[]);
  chat('止めて');b.entities.delete(10);b.tick();assert.deepEqual(calls,[]);assert.equal(b.auto,false);
});
test('Only a completed, unchanged house can be demolished after scope confirmation',()=>{
  const {b,chat,lines}=helper();
  chat('この家を取り壊して');assert.equal(b.job,null);
  chat('ここにレンガの小屋を建てて');
  const house=b.job;
  while(house.tasks.length){
    const t=house.tasks[0];b.lastSay=b.lastCommand=0;b.chatQueue=[];b.workTick();
    assert.equal(b.workAction?.phase,'command');b.world.change(t.x,t.y,t.z,45<<4);b.workTick();
  }
  assert.equal(b.built.blocks.length,55);b.lastCommand=0;b.chatQueue=[];
  chat('この家を取り壊して');assert.equal(b.job,house);assert.match(lines().at(-1),/55個壊す/);
  chat('チャッピー はい','Guest');assert.equal(b.job,house);
  chat('はい');assert.equal(b.job.kind,'demolish');assert.equal(b.job.total,55);
  chat('止めて');b.world.change(8,66,8,54<<4);chat('この家を取り壊して');assert.equal(b.job,null);assert.equal(b.confirmation,null);
});
test('Dropped items do not block work, but a living occupant does',()=>{
  const {b}=helper(false),t={x:7,y:64,z:7};
  b.entities.set(2,{object:2,...t});assert.equal(b.occupied(t),false);
  b.entities.set(3,{uuid:'guest',...t});assert.equal(b.occupied(t),true);
});
test('The extended local login authenticates early host stop even before the guest receives it',()=>{
  const {b,chat,commandsSent}=helper(true);
  let handler,host;
  c.observeLocalPlayer({addEventListener(_,f){handler=f;}},()=>b,n=>{host=n;});
  const send=dat=>handler({data:{ch:'~!LOCAL_PLAYER',dat:dat.buffer}});
  send(c.bytes(2,c.str('20030011-1111-1111-1111-111111111111'),c.str('Host'),0,5));
  assert.equal(host,'Host');
  const stop=name=>send(c.bytes(2,c.str(JSON.stringify({translate:'chat.type.text',with:[{text:name},{text:'止めて'}]})),0));
  chat('ここにレンガの家を建てて');assert.equal(b.job.total,55);
  stop('Guest');assert.equal(b.job.total,55);
  stop('Host');assert.equal(b.halted,true);assert.equal(b.job,null);
  chat('止めて');chat('再開');b.tick();assert.deepEqual(commandsSent(),[]);
});
test('A jump reaches a two-block wall, but a stop mid-jump only allows landing',()=>{
  for(const stop of [false,true]){
    const {b,chat}=helper(false);
    b.world.change(7,64,7,45<<4);b.world.change(7,65,7,45<<4);
    b.setInv(36,c.readSlot(new c.Reader([0,45,5,0,0,0])));
    chat('7 66 7 にレンガを置いて');assert.equal(b.mode,'work');
    const sent=[];b.send=p=>sent.push(p[1]);b.tick();assert.ok(b.jump);
    b.tick();if(stop)chat('止めて');
    for(let i=0;i<6;i++)b.tick();
    assert.equal(b.position.y,64);assert.equal(sent.filter(id=>id===8).length,stop?0:1);
  }
});
test('Normal grass growth and a delayed update do not double-issue a dig',()=>{
  const {b,chat}=helper(false);
  b.world.change(7,64,7,3<<4);chat('ここを整地して');b.world.change(7,64,7,2<<4);
  b.workTick();assert.equal(b.workAction.phase,'dig');
  b.workAction.finishAt=0;b.workTick();b.workAction.deadline=0;b.workTick();
  assert.equal(b.job.done,0);assert.equal(b.workAction,null);
  b.world.change(7,64,7,0);b.workTick();assert.equal(b.job.done,1);assert.equal(b.mode,'stay');
});
test('Late command updates are checked once on explicit resume, never replayed after stop',()=>{
  for(const stop of [false,true]){
    const {b,chat,commandsSent}=helper();
    chat('ここにレンガの小屋を建てて');b.lastSay=0;b.workTick();
    const t=b.job.tasks[0];assert.equal(t.sentId,45);assert.equal(b.job.done,0);
    b.workAction.deadline=0;b.workTick();assert.equal(b.job.paused,true);
    if(stop)chat('止めて');
    b.world.change(t.x,t.y,t.z,45<<4);b.tick();assert.equal(commandsSent().length,1);
    chat('再開');
    if(stop){assert.equal(b.job,null);continue;}
    assert.equal(b.mode,'work');assert.equal(b.job.done,1);assert.equal(b.job.tasks.length,54);
    b.lastCommand=b.lastSay=0;b.chatQueue=[];b.workTick();assert.equal(commandsSent().length,2);
    assert.notEqual(commandsSent()[0],commandsSent()[1]);
  }
});
