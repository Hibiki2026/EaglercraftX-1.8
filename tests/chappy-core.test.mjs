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
  assert.equal(c.intent('チャッピー 木を集めて'),'unavailable');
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
