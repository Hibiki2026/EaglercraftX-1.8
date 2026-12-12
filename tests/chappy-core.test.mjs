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
