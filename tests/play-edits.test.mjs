import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {lbMiss,lbLocale,lbRead,lbRay,playEdits} from '../relay/play-edits.mjs';
import {japanese} from '../relay/japanese.mjs';

test('movement across a chunk boundary preserves solid collisions',()=>{
  const data=readFileSync('index.html','utf8').match(/id="eaglercraftXClientBundle">[^,]+,([^<]+)/);
  const bytes=gunzipSync(Buffer.from(data[1],'base64'));
  const start=bytes.indexOf('function F5z(');
  const source=bytes.toString('utf8',start,bytes.indexOf('\nfunction ',start));
  let after=source;
  for(const [at,old,code] of [...playEdits].reverse()){
    if(at>=start&&at<start+source.length)after=after.replace(old,()=>code);
  }
  function scan(script){
    let reads=0;
    const hits=[],air={v:{bgT(){}}};
    const env={V:Object,BJ:Object,DB:Object,FQ:()=>false,B:()=>false,H:()=>[],G:{},
      CIG:()=>true,HYH:{},HLp:{r:air},Bz:()=>true,DSN:()=>true,H35:{},
      ENM:(chunk,q)=>q.u===64?{v:{bgT(){hits.push([chunk.x,q.k,q.u,q.m]);}}}:air,
      CGv:()=>[],CY:()=>0,Ca:Math.min,Cc:Math.max,
      world:{F:{ua:()=>true,bk(x){reads++;return {x};}}}};
    runInNewContext(script+';F5z(world,{}, {cE:15.5,cJ:16.2,b2:64,cG:66,cD:0.5,cK:1.2})',env);
    return {hits,reads};
  }
  const original=scan(source);
  assert.equal(original.reads,16);
  assert.equal(original.hits.length,4);
  assert.deepEqual(scan(after),{hits:original.hits,reads:2});
});
test('target bounds retain grazing and reverse rays',()=>{
  const box={cE:1,cJ:2,b2:1,cG:2,cD:1,cK:2};
  const v=x=>({c6:x,c_:0.75,c$:1});
  assert.equal(lbMiss(box,.25,v(3),v(0)),false);
  assert.equal(lbMiss(box,.24,v(0),v(3)),true);
});
test('camera reuses reads but never retains blocks across frames',()=>{
  let reads=0;
  const env={B:()=>false,F$B:()=>++reads,renderer:{},world:{}};
  runInNewContext('var lbProbe=null;'+lbRead+lbRay+';function FIW(w){return lbRead(w,{k:2,u:64,m:-1})}',env);
  for(let frame=1;frame<=2;frame++)for(let t=0;t<8;t++)assert.equal(env.lbRay(env.renderer,t,env.world),frame);
  assert.equal(reads,2);
});
test('Japanese additions only override Japanese',()=>{
  const env={lbJa:japanese,$rt_ustr:String,$rt_str:String,Eu$:(m,k,v)=>m.set(k,v)};
  runInNewContext(lbLocale.toString(),env);
  const m=new Map();
  env.lbLocale(m,'en_US');
  assert.equal(m.size,0);
  env.lbLocale(m,'ja_JP');
  assert.equal(m.get('eaglercraft.menu.editProfile'),'プロフィール編集');
});
