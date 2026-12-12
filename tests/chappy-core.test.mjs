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
