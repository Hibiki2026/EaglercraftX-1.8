import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Script,runInNewContext} from 'node:vm';
import {terrainLoader,terrainEdits,lbSection,lbAdvance,lbTerrainBudget,lbWordView} from '../relay/terrain.mjs';

test('u53 edits match exact decoded bytes and produce valid JavaScript',async()=>{
  const data=readFileSync('index.html','utf8').match(/id="eaglercraftXClientBundle">[^,]+,([^<]+)/);
  const zip=Buffer.from(data[1],'base64'),bytes=gunzipSync(zip);
  const hash=createHash('sha256').update(zip).digest('hex');
  assert.equal(terrainLoader('unknown'),'');
  assert.ok(terrainEdits(hash).length);
  for(const [offset,old] of terrainEdits(hash)){
    assert.equal(bytes.toString('utf8',offset,offset+old.length),old);
  }
  const ctx={Blob,scriptBlob:new Blob([bytes])};
  runInNewContext(terrainLoader(hash),ctx);
  const source=await ctx.scriptBlob.text();
  assert.match(source,/function lbSection/);
  new Script(source);
  // Exercise the real task loop with a deterministic clock and FIFO.
  const begin=source.indexOf('function Do5(');
  const loop=source.slice(begin,source.indexOf('\nfunction ',begin));
  let now=0;
  const queue=[1,2,3,4],done=[];
  const ctxLoop={
    FQ:()=>false,B:()=>false,De(){},HKS:{tm:{}},Bw(){},B$(){},HHE:()=>now,
    HE7:x=>x,H9:function(){this.fn=null;},HM:function(){},
    GR:x=>x,JW:()=>queue.shift(),P7(){},E7G:()=>true,
    EAX:(_,job)=>{done.push(job);now+=3;},Dc:(a,b)=>a>b,
    lbTerrainBudget:()=>5,state:{Kt:{get el(){return queue.length;}},Xz:0}
  };
  runInNewContext(loop+';Do5(state,100000000)',ctxLoop);
  assert.deepEqual(done,[1,2]);
  assert.deepEqual(queue,[3,4]);
  runInNewContext('Do5(state,100000000)',ctxLoop);
  assert.deepEqual(done,[1,2,3,4]);
  queue.push(5,6,7,8);
  ctxLoop.lbTerrainBudget=()=>8;
  runInNewContext('Do5(state,100000000)',ctxLoop);
  assert.deepEqual(done,[1,2,3,4,5,6,7]);
  assert.deepEqual(queue,[8]);
});

test('mesh time budget is bounded, with a safe default outside the renderer',()=>{
  assert.equal(lbTerrainBudget(),5);
  const ctx={window:{}};
  const budget=runInNewContext('('+lbTerrainBudget+')',ctx);
  for(const [value,expected] of [[undefined,5],[NaN,5],[-1,3.5],[6.25,6.25],[99,8]]){
    ctx.window.__lbTerrainBudgetMs=value;
    assert.equal(budget(),expected);
  }
});
test('air skip preserves all occupied positions and ordering including negative coordinates',()=>{
  const air={},registry={jO:{f:{data:[air]}}},origin={k:-32,u:48,m:-16};
  const ids=new Uint16Array(4096);
  const chunk={xT:{data:{3:{R8:{data:ids}}}}};
  const cache={bez:-3,a63:-2,bjr:{data:[null,{data:[null,chunk]}]}};
  assert.equal(lbSection(cache,origin,registry,air),ids);
  assert.equal(lbSection(cache,origin,registry,{}),null);
  assert.equal(lbSection(cache,{...origin,u:49},registry,air),null);
  for(const stride of [0,1,3,17,4095]){
    const expected=[],seen=[];
    for(let z=0;z<16;z++)for(let y=0;y<16;y++)for(let x=0;x<16;x++){
      const i=y*256+z*16+x;
      ids[i]=stride && i%stride===0?65535:0;
      if(ids[i])expected.push([x-32,y+48,z-16]);
    }
    const it={lbIds:ids,lbWords:lbWordView(ids),lbIndex:0,a5u:{},a4F:{cXj:origin}};
    while(lbAdvance(it))seen.push([it.a5u.k,it.a5u.u,it.a5u.m]);
    assert.deepEqual(seen,expected);
  }
});
test('paired empty-block scan never skips odd blocks or caches stale values',()=>{
  const ids=new Int16Array(4096),words=lbWordView(ids),origin={k:0,u:0,m:0};
  const it={lbIds:ids,lbWords:words,lbIndex:0,a5u:{},a4F:{cXj:origin}};
  ids[3]=-1;ids[511]=18;
  assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:3,u:0,m:0});
  ids[4]=8;assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:4,u:0,m:0});
  assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:15,u:1,m:15});
  assert.equal(lbAdvance(it),0);
  assert.equal(lbWordView(new Uint16Array(new ArrayBuffer(8194),2,4096)),null);
  assert.equal(lbWordView(new Array(4096).fill(0)),null);
});

test('whole empty row skipping handles every edge of sparse sections and live block changes',()=>{
  const ids=new Uint16Array(4096),origin={k:0,u:0,m:0};
  const it={lbIds:ids,lbWords:lbWordView(ids),lbIndex:0,a5u:{},a4F:{cXj:origin}};
  const points=[[0,0,0],[15,0,2],[0,3,2],[15,15,15]];
  for(const [x,y,z] of points)ids[y*256+z*16+x]=1;
  assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:0,u:0,m:0});
  ids[16]=65535; // a block placed into the next formerly empty row
  assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:0,u:0,m:1});
  for(const [x,y,z] of points.slice(1)){
    assert.equal(lbAdvance(it),1);assert.deepEqual(it.a5u,{k:x,u:y,m:z});
  }
  assert.equal(lbAdvance(it),0);
});
