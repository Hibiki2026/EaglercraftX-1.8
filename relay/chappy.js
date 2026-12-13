/* Chappy companion - an opt-in, local, headless guest for Hibiki shared worlds.
 * No AI service, credentials, server process, chat upload, or admin commands.
 * Work is planned from 1.8 LAN state. Optional built-in language models
 * may propose a site and shape, but never execute operations or commands.
 */
(() => {
  'use strict';
  // The ordinary launcher offers Chappy only after this browser hosts a room.
  // ?chappy=0 is a fail-safe: no companion hooks, UI, or network activity.
  if(typeof window!=='undefined' && (location.pathname!=='/play/' || new URLSearchParams(location.search).get('chappy')==='0'))return;
  const enc=new TextEncoder(),dec=new TextDecoder();
  const bytes=(...parts)=>{
    const arr=parts.map(p=>typeof p==='number'?Uint8Array.of(p):new Uint8Array(p));
    const out=new Uint8Array(arr.reduce((n,p)=>n+p.length,0));
    let i=0;for(const p of arr){out.set(p,i);i+=p.length;}return out;
  };
  const vi=n=>{n=n>>>0;const a=[];do{const b=n&127;n>>>=7;a.push(b|(n?128:0));}while(n);return Uint8Array.from(a);};
  const str=s=>{const b=enc.encode(s);return bytes(vi(b.length),b);};
  const short=s=>{const b=enc.encode(s);if(b.length>255)throw Error('short string');return bytes(b.length,b);};
  const long=s=>{const b=enc.encode(s);if(b.length>65535)throw Error('long string');return bytes(b.length>>8,b.length&255,b);};
  const packet=(id,...parts)=>bytes(0,vi(id),...parts);
  class Reader {
    constructor(b){this.b=new Uint8Array(b);this.v=new DataView(this.b.buffer,this.b.byteOffset,this.b.byteLength);this.i=0;}
    take(n){if(!Number.isSafeInteger(n)||n<0||this.i+n>this.b.length)throw Error('truncated packet');const b=this.b.subarray(this.i,this.i+n);this.i+=n;return b;}
    u8(){return this.take(1)[0];}
    angle(){return this.i8()*360/256;}
    i8(){const b=this.u8();return b>=128?b-256:b;}
    u16(){const p=this.i;this.take(2);return this.v.getUint16(p);}
    i32(){const p=this.i;this.take(4);return this.v.getInt32(p);}
    f32(){const p=this.i;this.take(4);return this.v.getFloat32(p);}
    f64(){const p=this.i;this.take(8);return this.v.getFloat64(p);}
    vint(){let n=0;for(let j=0;j<5;j++){const b=this.u8();n|=(b&127)<<(7*j);if(!(b&128))return n;}throw Error('bad varint');}
    string(){const n=this.vint();if(n>32767*4)throw Error('oversized string');return dec.decode(this.take(n));}
    small(){return dec.decode(this.take(this.u8()));}
    large(){return dec.decode(this.take(this.u16()));}
    uuid(){return Array.from(this.take(16),x=>x.toString(16).padStart(2,'0')).join('');}
    position(){const p=this.i;this.take(8);const hi=this.v.getUint32(p),lo=this.v.getUint32(p+4);
      return {x:hi>>6,y:((hi&63)<<6)|(lo>>>26),z:(lo<<6)>>6};}
  }
  const loginPacket=()=>packet(0,str('Chappy'),vi(5),[1,0,0,0,2],vi(5),[1,0,0,0,0]);
  const posPacket=(p,ground=true)=>{
    const b=new ArrayBuffer(33),v=new DataView(b);
    v.setFloat64(0,p.x);v.setFloat64(8,p.y);v.setFloat64(16,p.z);
    v.setFloat32(24,p.yaw||0);v.setFloat32(28,p.pitch||0);v.setUint8(32,ground?1:0);
    return packet(6,b);
  };
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const key=(x,z)=>x+','+z;
  // Full, safe supporting blocks only. Unknown data, water, lava, slabs,
  // fences, ladders, pressure plates, farmland, ice etc. are not guessed safe.
  const floorBlocks=new Set([1,2,3,4,5,7,12,13,14,15,16,17,19,20,21,22,23,24,25,35,41,42,43,45,47,48,49,56,57,58,61,62,73,74,80,82,84,86,87,89,91,97,98,99,100,103,110,112,121,123,124,125,129,133,137,152,153,155,158,159,162,168,169,170,172,173,174,179,181]);
  const passBlocks=new Set([0,6,31,32,37,38,39,40,50,59,63,68,83,104,105,106,115,141,142,175]);
  class World {
    constructor(){this.chunks=new Map();}
    clear(){this.chunks.clear();}
    load(x,z,mask,data,whole){
      const k=key(x,z);if(whole&&mask===0){this.chunks.delete(k);return;}
      const sections=whole?new Map():(this.chunks.get(k)||new Map());if(whole)sections.complete=true;
      let offset=0;const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
      for(let sy=0;sy<16;sy++)if(mask&(1<<sy)){
        if(offset+8192>data.length)throw Error('bad chunk');
        const a=new Uint16Array(4096);for(let j=0;j<4096;j++)a[j]=v.getUint16(offset+j*2,true);
        sections.set(sy,a);offset+=8192;
      }
      this.chunks.delete(k);this.chunks.set(k,sections);
      while(this.chunks.size>100)this.chunks.delete(this.chunks.keys().next().value);
    }
    block(x,y,z){
      if(y<0||y>255)return -1;
      const c=this.chunks.get(key(x>>4,z>>4));if(!c)return -1;
      const a=c.get(y>>4);return a?a[((y&15)<<8)|((z&15)<<4)|(x&15)]>>4:c.complete?0:-1;
    }
    change(x,y,z,state){
      const c=this.chunks.get(key(x>>4,z>>4));if(!c||y<0||y>255)return;
      let a=c.get(y>>4);if(!a){if(!c.complete)return;a=new Uint16Array(4096);c.set(y>>4,a);}
      a[((y&15)<<8)|((z&15)<<4)|(x&15)]=state;
    }
    stand(x,y,z){
      return floorBlocks.has(this.block(x,y-1,z))&&passBlocks.has(this.block(x,y,z))&&passBlocks.has(this.block(x,y+1,z));
    }
  }
  // Bounded A* on known level ground. No teleporting or walking through
  // unknown chunks. Return the closest safely reachable cell when necessary.
  function route(world,p,target,within=2){
    const x0=Math.floor(p.x),y=Math.round(p.y),z0=Math.floor(p.z);
    if(Math.abs(p.y-y)>0.12||!world.stand(x0,y,z0))return [];
    const tx=Math.floor(target.x),tz=Math.floor(target.z),heur=(x,z)=>Math.abs(x-tx)+Math.abs(z-tz);
    const start={x:x0,z:z0,g:0,h:heur(x0,z0),parent:null};
    const open=[start],seen=new Map([[key(x0,z0),0]]);
    let best=start;
    for(let n=0;open.length&&n<1200;n++){
      let i=0;for(let j=1;j<open.length;j++)if(open[j].g+open[j].h<open[i].g+open[i].h)i=j;
      const cur=open.splice(i,1)[0];
      if(cur.h<best.h)best=cur;
      if(cur.h<=within) {best=cur;break;}
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const x=cur.x+dx,z=cur.z+dz,g=cur.g+1,k=key(x,z);
        if(Math.abs(x-x0)>24||Math.abs(z-z0)>24||!world.stand(x,y,z)||(seen.has(k)&&seen.get(k)<=g))continue;
        seen.set(k,g);open.push({x,z,g,h:heur(x,z),parent:cur});
      }
    }
    const result=[];while(best.parent){result.push({x:best.x+.5,y,z:best.z+.5});best=best.parent;}
    return result.reverse();
  }

  // All jobs operate on actual received blocks and inventory, with no commands,
  // creative-slot packets, fabricated resources or edits to the host's save.
  const faces=[[0,-1,0],[0,1,0],[0,0,-1],[0,0,1],[-1,0,0],[1,0,0]];
  const materials=new Set([1,3,4,5,17,24,35,45,48,98,112,159,162,172]);
  const natural=new Set([1,2,3,12,13,18,31,32,37,38,39,40,78,161]);
  const ores=new Set([14,15,16,21,56,73,74,129,153]);
  const logs=new Set([17,162]);
  const oreNames={14:'金',15:'鉄',16:'石炭',21:'ラピスラズリ',56:'ダイヤ',73:'レッドストーン',74:'レッドストーン',129:'エメラルド',153:'ネザークォーツ'};
  const pickaxes=new Map([[270,1],[274,2],[257,3],[278,4],[285,1]]);
  const axes=new Set([271,275,258,279,286]),shovels=new Set([269,273,256,277,284]);
  function int16(n){return Uint8Array.of(n>>8&255,n&255);}
  function blockPos(x,y,z){
    const b=new ArrayBuffer(8),v=new DataView(b);
    v.setUint32(0,((x&0x3ffffff)<<6)|((y&4095)>>6));
    v.setUint32(4,((y&63)<<26)|(z&0x3ffffff));
    return new Uint8Array(b);
  }
  function digPacket(status,p,face){return packet(7,vi(status),blockPos(p.x,p.y,p.z),face);}
  function placePacket(p,face,slot){
    const hit=faces[face].map(d=>d===1?16:d===-1?0:8);
    return packet(8,blockPos(p.x,p.y,p.z),face,slot.raw,...hit);
  }
  // Slot format uses ordinary uncompressed NBT. Bound both nesting and array
  // counts, and preserve original bytes when sending a real held block.
  function readNBT(r,type,depth=0){
    if(depth>32)throw Error('NBT nesting');
    const length=()=>{const n=r.i32();if(n<0||n>1048576)throw Error('NBT count');return n;};
    switch(type){
      case 0:return;
      case 1:r.take(1);return;case 2:r.take(2);return;case 3:case 5:r.take(4);return;case 4:case 6:r.take(8);return;
      case 7:r.take(length());return;case 8:r.take(r.u16());return;
      case 9:{const t=r.u8(),n=length();if(t===0&&n)throw Error('NBT end list');for(let i=0;i<n;i++)readNBT(r,t,depth+1);return;}
      case 10:{for(let i=0;i<65536;i++){const t=r.u8();if(!t)return;r.take(r.u16());readNBT(r,t,depth+1);}throw Error('NBT tags');}
      case 11:r.take(length()*4);return;
      case 12:r.take(length()*8);return;
      default:throw Error('NBT tag');
    }
  }
  function readSlot(r){
    const start=r.i,id=r.u16();if(id===65535)return null;
    const count=r.u8(),damage=r.u16(),t=r.u8();
    if(t){r.take(r.u16());readNBT(r,t);}
    return {id,count,damage,raw:r.b.slice(start,r.i)};
  }
  function workSize(message){
    const t=message.normalize('NFKC');const m=t.match(/(\d+)\s*[xX×＊*]\s*(\d+)/);return m?(m[1]===m[2]?Number(m[1]):0):5;
  }
  function makeJob(world,kind,center,size=5,message=''){
    const x=Math.floor(center.x),y=Math.round(center.y),z=Math.floor(center.z);
    if(y<2||y>250)return {error:'この高さでは安全に作業できないよ。'};
    if(![3,5,7,9,11,13].includes(size))return {error:'建築範囲は3〜13の奇数の正方形で指定してね。'};
    const tasks=[],r=(size-1)/2,skip={count:0};
    const add=(op,bx,by,bz,expected,group=0)=>{
      tasks.push({op,x:bx,y:by,z:bz,expected,group,attempts:0});
    };
    if(kind==='flatten'){
      // Only remove natural blocks above the selected level. Never excavate
      // the supporting floor, water/lava, containers, machines or structures.
      for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
        const bx=x+dx,bz=z+dz;
        for(let by=y+1;by>=y;by--){
          const id=world.block(bx,by,bz);
          if(id<0)return {error:'地形を読み込めていないよ。近くまで来てから頼んでね。'};
          if(id===0)continue;
          if(natural.has(id))add('dig',bx,by,bz,id,0);else skip.count++;
        }
        const ground=world.block(bx,y-1,bz),below=world.block(bx,y-2,bz);
        if(ground<0||below<0)return {error:'足元の地形がまだ読み込めていないよ。'};
        if(ground===0&&floorBlocks.has(below))add('place',bx,y-1,bz,0,1);
        else if(!floorBlocks.has(ground))skip.count++;
      }
    }else if(kind==='house'||kind==='platform'){
      // Construct without destroying anything. Keep a two-block doorway and
      // the floor walkable. Build the roof from its supported perimeter inward.
      if(kind==='house'&&/豪華|洋風|窓|立派|おしゃれ|屋根付き/.test(message)){
        if(size<5)return {error:'窓付きの家は5×5以上にしてね。'};
        for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          const bx=x+dx,bz=z+dz;
          if(!floorBlocks.has(world.block(bx,y-1,bz)))return {error:'建築場所を先に整地してね。'};
          for(let h=0;h<=3;h++)if(world.block(bx,y+h,bz)!==0)return {error:'建築範囲にブロックがあるよ。空いている場所に移動してね。'};
        }
        for(let h=0;h<3;h++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          if(Math.abs(dx)!==r&&Math.abs(dz)!==r)continue;
          const corner=Math.abs(dx)===r&&Math.abs(dz)===r;
          if(dx===0&&dz===r&&h<2)continue;
          // Two-sided windows, an open entrance and contrasting corner posts.
          if(h===1&&!corner&&((Math.abs(dx)===r&&Math.abs(dz)<=r-2)||(Math.abs(dz)===r&&Math.abs(dx)<=r-2&&dz!==r)))continue;
          add('place',x+dx,y+h,z+dz,0,h);
          if(corner)tasks[tasks.length-1].material=17;
        }
        for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          add('place',x+dx,y+3,z+dz,0,3+r-Math.max(Math.abs(dx),Math.abs(dz)));
          tasks[tasks.length-1].material=5;
        }
        // The upper central stripe gives the roof a visible ridge.
        for(let dz=-r;dz<=r;dz++){
          if(world.block(x,y+4,z+dz)!==0)return {error:'屋根の上が空いていないよ。'};
          add('place',x,y+4,z+dz,0,4+r);tasks[tasks.length-1].material=5;
        }
      }else if(kind==='house'){
        for(let h=0;h<2;h++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          if(Math.abs(dx)!==r&&Math.abs(dz)!==r)continue;
          if(dx===0&&dz===r)continue;
          const bx=x+dx,bz=z+dz,by=y+h,id=world.block(bx,by,bz);
          if(id<0||world.block(bx,y-1,bz)<0)return {error:'地形を読み込みきっていないよ。'};
          if(!floorBlocks.has(world.block(bx,y-1,bz)))return {error:'家を建てる場所の足元を先に整地してね。'};
          if(id===0)add('place',bx,by,bz,0,h);
          else if(!floorBlocks.has(id))skip.count++;
        }
        for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          const id=world.block(x+dx,y+2,z+dz);
          if(id<0)return {error:'屋根の場所が読み込めていないよ。'};
          if(id===0)add('place',x+dx,y+2,z+dz,0,2+r-Math.max(Math.abs(dx),Math.abs(dz)));
          else if(!floorBlocks.has(id))skip.count++;
        }
      }else{
        for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
          const bx=x+dx,bz=z+dz,id=world.block(bx,y-1,bz);
          if(id<0)return {error:'足元の地形がまだ読み込めていないよ。'};
          if(id===0&&floorBlocks.has(world.block(bx,y-2,bz)))add('place',bx,y-1,bz,0);
          else if(!floorBlocks.has(id))skip.count++;
        }
      }
    }else if(kind==='wood'||kind==='mine'){
      let allowed=kind==='wood'?logs:ores;
      const selected=Object.entries(oreNames).filter(([,name])=>message.includes(name)).map(([id])=>Number(id));
      if(kind==='mine'&&selected.length)allowed=new Set(selected);
      else if(kind==='mine'&&/石(?:を|の|が|だけ|集|掘)|丸石/.test(message))allowed=new Set([1]);
      for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++)for(let by=y-1;by<=y+3;by++){
        const bx=x+dx,bz=z+dz,id=world.block(bx,by,bz);
        // Never dig the walking level away. Mine only blocks at/above feet.
        if(by<y||!allowed.has(id)||kind==='wood'&&!naturalTree(world,{x:bx,y:by,z:bz}))continue;
        if(faces.some(d=>world.block(bx+d[0],by+d[1],bz+d[2])===0))add('dig',bx,by,bz,id);
      }
      tasks.sort((a,b)=>dist(a,center)-dist(b,center));
      tasks.splice(kind==='wood'?12:8);
    }
    const label={flatten:'整地',house:'家の建築',platform:'足場の整備',wood:'木材集め',mine:'採掘'}[kind];
    tasks.sort((a,b)=>a.group-b.group||dist(a,center)-dist(b,center));
    return {kind,label,tasks,total:tasks.length,done:0,skipped:skip.count,size,center:{x,y,z},started:Date.now()};
  }
  const eye=p=>({x:p.x,y:p.y+1.62,z:p.z});
  function lineClear(world,from,to){
    const d=dist(from,to);if(d>4.25)return false;
    const n=Math.max(1,Math.ceil(d*10));
    for(let i=0;i<=n;i++){
      const x=Math.floor(from.x+(to.x-from.x)*i/n),y=Math.floor(from.y+(to.y-from.y)*i/n),z=Math.floor(from.z+(to.z-from.z)*i/n);
      if(!passBlocks.has(world.block(x,y,z)))return false;
    }
    return true;
  }
  function interaction(world,p,task){
    const from=eye(p);
    for(let face=0;face<6;face++){
      const d=faces[face],block=task.op==='dig'?task:{x:task.x-d[0],y:task.y-d[1],z:task.z-d[2]};
      if(task.op==='place'){
        const id=world.block(block.x,block.y,block.z);
        // No interacting with containers, doors or redstone machines.
        if(!floorBlocks.has(id)||[23,25,47,58,61,62,84,123,124,137,158].includes(id))continue;
      }
      const to={x:block.x+.5+d[0]*.52,y:block.y+.5+d[1]*.52,z:block.z+.5+d[2]*.52};
      if((from.x-to.x)*d[0]+(from.y-to.y)*d[1]+(from.z-to.z)*d[2]<0)continue;
      if(lineClear(world,from,to))return {block,face,to};
    }
    return null;
  }
  // The top of a two-block wall is above eye level. Only consider a
  // normal jump when both the ascent and the landing cell are clear.
  function reach(world,p,task){
    const direct=interaction(world,p,task);
    if(direct||task.op!=='place'||task.y<p.y+2||task.y>p.y+3)return direct;
    const y=Math.round(p.y);
    if(Math.abs(p.y-y)>.01)return null;
    for(const dx of [-.3,.3])for(const dz of [-.3,.3]){
      const x=Math.floor(p.x+dx),z=Math.floor(p.z+dz);
      if(x===task.x&&z===task.z||!world.stand(x,y,z)||world.block(x,y+2,z)||world.block(x,y+3,z))return null;
    }
    const hit=interaction(world,{...p,y:y+1.249},task);
    return hit?{...hit,jump:true}:null;
  }
  function workRoute(world,p,task,avoid=new Set()){
    const x=Math.floor(p.x),z=Math.floor(p.z),y=Math.round(p.y);
    if(Math.abs(p.y-y)>.12||!world.stand(x,y,z))return [];
    const start={x,z,parent:null},queue=[start],seen=new Set([key(x,z)]);
    for(let i=0;i<queue.length&&i<650;i++){
      const cur=queue[i],position={x:cur.x+.5,y,z:cur.z+.5};
      if(!avoid.has(key(cur.x,cur.z))&&reach(world,position,task)&&!(cur.x===task.x&&cur.z===task.z&&task.y>=y-1&&task.y<=y+1)){
        const path=[];for(let a=cur;a.parent;a=a.parent)path.push({x:a.x+.5,y,z:a.z+.5});
        if(!path.length&&dist(p,position)>.08)path.push(position);
        if(path.length)return path.reverse();
      }
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=cur.x+dx,nz=cur.z+dz,k=key(nx,nz);
        if(Math.abs(nx-x)>16||Math.abs(nz-z)>16||seen.has(k)||!world.stand(nx,y,nz))continue;
        seen.add(k);queue.push({x:nx,z:nz,parent:cur});
      }
    }
    return [];
  }
  const requiresPick=id=>ores.has(id)||[1,4,24,45,48,49,98,112,155,159,172,41,42,57,133].includes(id);
  const identity=p=>p.x+','+p.y+','+p.z;
  const builtBlocks=new Set([4,5,20,24,35,41,42,45,47,48,49,50,53,54,57,58,61,62,64,67,68,71,85,89,98,101,102,107,108,109,112,114,126,128,133,134,135,136,155,156,159,163,164,172]);
  function likelyStructure(world,p){
    if(builtBlocks.has(p.expected))return true;
    return faces.some(([dx,dy,dz])=>builtBlocks.has(world.block(p.x+dx,p.y+dy,p.z+dz)));
  }
  function naturalTree(world,p){
    // Only vertical trunks on natural soil with a canopy and no nearby
    // construction. Leaves next to a log beam alone are not a tree.
    let base=p.y;
    while(base>0&&p.y-base<12&&logs.has(world.block(p.x,base-1,p.z)))base--;
    if(![2,3,110].includes(world.block(p.x,base-1,p.z)))return false;
    let leaves=0;
    for(let y=base;y<=p.y+5;y++)for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++){
      const id=world.block(p.x+dx,y,p.z+dz);
      if(id<0||builtBlocks.has(id))return false;
      if(id===18||id===161)leaves++;
    }
    return leaves>=5;
  }
  function digArea(world,plan,built){
    const {kind,size,center}=plan,tasks=[];
    if(kind==='demolish'){
      if(!built||xyz(center)!==xyz(built.center))return {error:'対象の建物を特定できないよ。取り壊せるのは、ここで僕が建てた直近の家だけだよ。'};
      for(const t of built.blocks){
        if(world.block(t.x,t.y,t.z)!==t.expected)return {error:'建てたときから形が変わっているので取り壊しは見送るね。'};
        tasks.push({...t,op:'dig',attempts:0});
      }
      tasks.sort((a,b)=>b.y-a.y);
    }else{
      if(![3,5,7,9,11,13].includes(size))return {error:'一層の掘削は一辺3〜13の奇数の正方形で指定してね。'};
      const r=(size-1)/2;
      for(let x=center.x-r;x<=center.x+r;x++)for(let z=center.z-r;z<=center.z+r;z++){
        const y=center.y,id=world.block(x,y,z);
        if(!id)continue;
        if(!natural.has(id)&&!ores.has(id))return {error:'指定範囲に掘れない物があるよ。範囲を狭めてね。'};
        if(plan.material&&id!==plan.material)continue;
        tasks.push({op:'dig',x,y,z,expected:id,attempts:0});
      }
    }
    return {kind,label:kind==='demolish'?'家の取り壊し':'一層の掘削',tasks,center,size,total:tasks.length,done:0,skipped:0,started:Date.now()};
  }
  function requiredPick(id){return id===49?4:[56,14,73,74,129,41,57,133].includes(id)?3:[15,21,42].includes(id)?2:1;}
  function toolFor(inventory,id){
    const hot=inventory.slice(36,45);
    let index=-1;
    if(requiresPick(id)){
      const min=requiredPick(id);
      index=hot.findIndex(s=>s&&pickaxes.get(s.id)>=min);
      if(index<0)return null;
      return {index,time:Math.max(600,(id===1||id===4?1800:3500)/pickaxes.get(hot[index].id)+350)};
    }
    const set=logs.has(id)?axes:shovels;
    index=hot.findIndex(s=>s&&set.has(s.id));
    if(index<0)index=hot.findIndex(s=>!s);
    if(index<0)index=0;
    return {index,time:logs.has(id)?(hot[index]&&axes.has(hot[index].id)?2200:3600):[2,3,12,13].includes(id)?1100:750};
  }
  function materialFor(inventory,kind,preferred,strict=false){
    const fallback=kind==='flatten'||kind==='platform'?[3,4,1,5,24,45,98]:[5,4,45,98,1,24,35,112,159,172,48,3,17,162];
    if(strict&&preferred){const index=inventory.slice(36,45).findIndex(s=>s?.id===preferred&&s.count>0);return index<0?null:{index,slot:inventory[36+index]};}
    const preference=preferred?[preferred,...fallback.filter(id=>id!==preferred)]:fallback;
    for(const id of preference){
      const index=inventory.slice(36,45).findIndex(s=>s&&s.id===id&&s.count>0&&materials.has(s.id));
      if(index>=0)return {index,slot:inventory[36+index]};
    }
    return null;
  }



  const foods=new Map([[297,5],[320,8],[364,8],[366,6],[350,5],[393,5],[400,8],[424,6],[412,5],[260,4],[360,2],[319,3],[363,3],[349,2],[391,3],[392,1],[411,3],[423,2],[357,2]]);
  function sameStack(a,b){
    return !!a&&!!b&&a.id===b.id&&a.damage===b.damage&&a.raw.length===b.raw.length&&a.raw.slice(3).every((n,i)=>n===b.raw[i+3]);
  }
  function stackCount(stack,count){
    if(!stack||count<=0)return null;
    const raw=stack.raw.slice();raw[2]=count;return {...stack,count,raw};
  }
  const totalItem=(inv,pred)=>inv.slice(9,45).reduce((n,s)=>n+(s&&pred(s)?s.count:0),0);
  function inventoryClickPacket(slot,button,action,mode,old){
    return packet(0x0e,0,int16(slot),button,int16(action),mode,old?old.raw:[255,255]);
  }
  function foodPacket(slot){return packet(8,blockPos(-1,-1,-1),255,slot.raw,0,0,0);}
  // Plan a real 2x2 recipe, using only actual stacks and an empty result slot.
  // The crafted stack is taken only after the server supplies its output.
  function craftPlan(inventory,kind){
    if(inventory.slice(0,5).some(Boolean))return null;
    const recipes={planks:{ids:[17,162],cells:[1],output:5,count:4},sticks:{ids:[5],cells:[1,3],output:280,count:4},table:{ids:[5],cells:[1,2,3,4],output:58,count:1}};
    const recipe=recipes[kind];if(!recipe)return null;
    const src=inventory.findIndex((s,i)=>i>=9&&i<=44&&s&&recipe.ids.includes(s.id)&&s.count>=recipe.cells.length);
    if(src<0)return null;
    const dst=inventory.findIndex((s,i)=>i>=36&&i<=44&&!s);
    const dest=dst>=0?dst:inventory.findIndex((s,i)=>i>=9&&i<36&&!s);
    if(dest<0)return null;
    const steps=[{slot:src,button:0},...recipe.cells.map(slot=>({slot,button:1})),{slot:src,button:0,ifCursor:true},
      {waitOutput:true,id:recipe.output,count:recipe.count},{slot:0,button:0,consume:recipe.cells},{slot:dest,button:0}];
    return {kind,steps,recipe,dest,started:Date.now()};
  }
  function predictClick(inventory,cursor,step){
    const i=step.slot,old=inventory[i]||null,changes=[];
    if(step.mode===2){
      const dest=36+step.button;
      if(i<9||i>35||dest<36||dest>44||cursor)return null;
      changes.push([i,inventory[dest]||null],[dest,old]);
      return {changes,cursor,expected:null};
    }
    if(i===0){
      if(cursor||!old||!step.consume)return null;
      for(const slot of step.consume){const ingredient=inventory[slot];if(!ingredient)return null;changes.push([slot,stackCount(ingredient,ingredient.count-1)]);}
      changes.push([0,null]);return {changes,cursor:old,expected:old};
    }
    if(i<1||i>44||i>=5&&i<=8)return null;
    let nextCursor=cursor,nextSlot=old;
    if(!cursor&&old){
      const amount=step.button===1?Math.ceil(old.count/2):old.count;
      nextSlot=stackCount(old,old.count-amount);nextCursor=stackCount(old,amount);
    }else if(cursor&&!old){
      const amount=step.button===1?1:cursor.count;
      nextSlot=stackCount(cursor,amount);nextCursor=stackCount(cursor,cursor.count-amount);
    }else if(cursor&&old&&sameStack(cursor,old)){
      const limit=64,amount=Math.max(0,Math.min(limit-old.count,step.button===1?1:cursor.count));
      nextSlot=stackCount(old,old.count+amount);nextCursor=stackCount(cursor,cursor.count-amount);
    }else if(cursor&&old)return null;
    changes.push([i,nextSlot]);return {changes,cursor:nextCursor,expected:old};
  }
  function nearbyNaturalLogs(world,center){
    const j=makeJob(world,'wood',center,5,'木材');
    if(!j.tasks)return j;
    j.tasks=j.tasks.filter(t=>naturalTree(world,t));
    // Leave the base until last so the soil and canopy can still be
    // checked immediately before removing each remaining section.
    j.tasks.sort((a,b)=>b.y-a.y||dist(a,center)-dist(b,center));
    j.tasks.splice(8);j.total=j.tasks.length;return j;
  }
  const dangerMobs=new Set([50,51,52,54,55,57,59,60,61,62,65,66,67,68]);
  const foodMobs=new Set([90,91,92,93,101]);

  function commandChoice(message,pending=false){
    if(/[?？「」『』]/.test(message))return null;
    const t=message.normalize('NFKC').replace(/(?:@?chappy|チャッピー|ちゃっぴー|チャッピイ)/ig,'').replace(/[\s、。,.:：!！?？「」]/g,'').toLowerCase();
    if(/^(?:コマンド|command)(?:は)?(?:あり|有り|有|オン|on|使用する|使って|使う)(?:で|にして|でお願い|お願いします|にする)?$/.test(t))return true;
    if(/^(?:コマンド|command)(?:は)?(?:なし|無し|無|オフ|off|使用しない|使わない|使わないで)(?:で|にして|でお願い|お願いします|にする)?$/.test(t))return false;
    if(/^(?:コマンド|command)(?:は|を)?(?:自由に|好きに)?(?:使って(?:も)?(?:いい|ええ)|許可する|使ってくれ|ありにして)(?:よ|ね|で|ぞ)?$/.test(t))return true;
    if(/^(?:コマンド|command)(?:は|を)?(?:禁止|使わずに|無しで|使ったらだめ|使わんといて)(?:ね|お願い)?$/.test(t))return false;
    if(pending&&/^(?:自由に)?使って(?:も)?(?:いい|ええ)(?:よ|で|ぞ)?$/.test(t))return true;
    if(pending&&/^(?:使わないで|使わんといて|使わなくていい)(?:ね|よ)?$/.test(t))return false;
    if(pending&&/^(?:あり|有り|有|はい|yes|on)(?:で|お願いします|でお願い)?$/.test(t))return true;
    if(pending&&/^(?:なし|無し|無|いいえ|no|off)(?:で|お願いします|でお願い)?$/.test(t))return false;
    return null;
  }
  const blockNames={
    1:['石','stone'],3:['土','dirt'],4:['丸石','cobblestone'],5:['板材','planks'],17:['原木','log'],
    20:['ガラス','glass'],24:['砂岩','sandstone'],35:['羊毛','wool'],41:['金ブロック','gold_block'],
    42:['鉄ブロック','iron_block'],45:['レンガ','brick_block'],48:['苔石','mossy_cobblestone'],
    49:['黒曜石','obsidian'],50:['松明','torch'],54:['チェスト','chest'],57:['ダイヤブロック','diamond_block'],
    58:['作業台','crafting_table'],61:['かまど','furnace'],89:['グロウストーン','glowstone'],
    98:['石レンガ','stonebrick'],112:['ネザーレンガ','nether_brick'],133:['エメラルドブロック','emerald_block'],
    155:['クォーツブロック','quartz_block'],159:['色付き粘土','stained_hardened_clay'],172:['堅焼き粘土','hardened_clay']
  };
  const blockAliases=[
    [/石れんが|石レンガ|石煉瓦/,98],[/ネザー(?:レンガ|れんが)/,112],[/苔(?:むした)?丸石|苔石/,48],
    [/ダイヤ(?:モンド)?(?:の)?ブロック/,57],[/鉄の?ブロック/,42],[/金の?ブロック/,41],[/エメラルドの?ブロック/,133],
    [/黒曜石/,49],[/砂岩/,24],[/丸石/,4],[/原木|丸太/,17],[/たいまつ|タイマツ/,50],[/れんが|煉瓦/,45],
    [/硝子/,20],[/かまど|カマド/,61],[/木材|板材|木造|木製/,5],
    ...Object.entries(blockNames).filter(([id])=>+id!==1&&+id!==3).map(([id,[name]])=>[new RegExp(name),+id]),
    [/木(?!こり|を切|を伐)/,5],[/土(?!地)/,3],[/(?:^|[^鉱炭宝発赤])石(?!炭|英)/,1]
  ];
  const furnishing=new Set([50,54,58,61]);
  const commandBlocks=Object.fromEntries(Object.entries(blockNames).map(([id,[,name]])=>[id,name]));
  function namedBlock(text){return blockAliases.find(([re])=>re.test(text))?.[1];}
  function jobMaterial(kind,message){
    return namedBlock(message)??(kind==='flatten'?3:kind==='platform'?4:5);
  }
  const xyz=p=>[p.x,p.y,p.z].map(Math.floor).join(' ');
  const point=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
  const names=/(?:@?chappy|チャッピー|ちゃっぴー|チャッピイ|チャッピ|ちゃっぴ)[、,：:!！?？\s]*/ig;
  function requestText(text){
    return text.normalize('NFKC').replace(names,'').replace(/\s+$/,'').replace(/[−ー](?=\d)/g,'-').replace(/[、，]/g,',').trim();
  }
  // A ray from the owner's eyes. Stop at the first unloaded cell, never
  // project through a wall. Keep the hit and adjacent cells distinct.
  function sight(world,owner){
    if(!Number.isFinite(owner.pitch)||!Number.isFinite(owner.yaw))return null;
    const a=owner.yaw*Math.PI/180,b=owner.pitch*Math.PI/180,from=eye(owner);
    const d={x:-Math.sin(a)*Math.cos(b),y:-Math.sin(b),z:Math.cos(a)*Math.cos(b)};
    const cell=point(from),axes=['x','y','z'];
    for(let n=0;n<48;n++){
      let axis,t=Infinity;
      for(const k of axes){
        if(Math.abs(d[k])<1e-9)continue;
        const gap=(cell[k]+(d[k]>0?1:0)-from[k])/d[k];
        if(gap<t){axis=k;t=gap;}
      }
      if(t>16||!axis)return null;
      const near={...cell};cell[axis]+=Math.sign(d[axis]);
      const block=world.block(cell.x,cell.y,cell.z);
      if(block<0)return null;
      if(!passBlocks.has(block))return {hit:cell,near};
    }
    return null;
  }
  const relative=/(?:右斜め前|左斜め前|右前|左前|右後ろ|左後ろ|目の前|目のまえ|正面|真ん前|前方|まえ|前|うしろ|後ろ|背後|後方|右(?:側|手)?|左(?:側|手)?|みぎ|ひだり|真上|真下|東|西|南|北)/;
  const sightWords=/これを壊|このブロック|あそこ|そこ(?!ら)|あっち|ここを見|見て(?:い?る|ん|た)|狙って|照準|(?:カーソル|視線|視点)の?先|指して/;
  function locate(world,owner,text,kind,size){
    const s=requestText(text).replace(/(?:名前|前回|さっきの前)/g,'');
    const labeled=s.replace(/\d+\s*[xX×*]\s*\d+/g,'').replace(/([xyz])\s*[:=]?\s*([+~\d-]+)/ig,' $2 ');
    const m=labeled.match(/(?:^|[^\d.+~\-])(~[+-]?\d+|~|[+-]?\d+)[,\s]+(~[+-]?\d+|~|[+-]?\d+)[,\s]+(~[+-]?\d+|~|[+-]?\d+)(?![\d.~+\-]|[,\s]+\d)/);
    if(m){
      const dest={};
      for(const [i,k] of ['x','y','z'].entries()){
        const v=m[i+1];
        if(v.startsWith('~')&&!owner)return {error:'相対座標の基準が見えないよ。こっちに来てくれる？'};
        dest[k]=v.startsWith('~')?Math.floor(owner[k])+Number(v.slice(1)):Number(v);
      }
      if(Object.values(dest).every(Number.isSafeInteger)&&Math.abs(dest.x)<30000000&&Math.abs(dest.z)<30000000&&dest.y>=1&&dest.y<=255)return {center:dest};
      return {error:'座標が範囲外だよ。X Y Z の順にもう一度教えて。'};
    }
    if(/座標|[xyz]\s*[:=]?\s*[-\d~]|~|[-\d]\s*,\s*[-\d]|\d\s+[-\d]/i.test(s.replace(/\d+\s*[x×*]\s*\d+/ig,'')))
      return {error:'座標は「100 64 -20」のように、X Y Z の3つを整数で教えてね。'};
    // 「右に3マス、そこに」 refers to the offset, not the crosshair.
    const dir=relative.exec(s)?.[0];
    if(sightWords.test(dir?s.replace(/そこに|そこへ/g,''):s)){
      const ray=owner&&sight(world,owner);
      if(!ray)return {error:'どのブロックか見えなかったよ。16マス以内の地面に照準を合わせるか、座標を教えて。'};
      const above={...ray.hit,y:ray.hit.y+1};
      return {center:kind==='dig'?ray.hit:kind==='place'&&!/上に|上へ/.test(s)?ray.near:above,ray};
    }
    if(!dir&&!/ここ|足元|足下|この辺|周り|まわり|今いる|この場所|現在地/.test(s))return null;
    if(!owner)return {error:'今はそっちが見えないよ。近くに来るか座標で教えてね。'};
    const center=point(owner);
    if(!dir)return {center};
    const count=s.match(/(\d+)\s*(?:マス|ます|ブロック)(?:先|分)?(?:の)?(?:前|右|左|後ろ|上|下|東|西|南|北|まえ|うしろ)/)
      ||s.slice(s.indexOf(dir)+dir.length).match(/^\s*(?:に|へ|の|から)?\s*(\d+)\s*(?:マス|ます|ブロック|m|先)/i);
    const radius=['house','platform','flatten','floor'].includes(kind)?Math.floor(size/2):0;
    const distance=count&&!/マスの(?:高さの)?柱/.test(s)?Number(count[1]):radius+1;
    if(distance<1||distance>64)return {error:'距離は1〜64マスでお願い。'};
    if(dir==='真上'||dir==='真下'){center.y+=dir==='真上'?distance:-distance;return {center};}
    const cardinal={東:[1,0],西:[-1,0],南:[0,1],北:[0,-1]};
    let delta=cardinal[dir];
    if(!delta){
      if(!Number.isFinite(owner.yaw))return {error:'まだ向きが分からないよ。少し視点を動かしてもう一度言ってね。'};
      const turn=/右前|右斜め前/.test(dir)?45:/左前|左斜め前/.test(dir)?-45:dir==='左後ろ'?-135:dir==='右後ろ'?135:
        /右|みぎ/.test(dir)?90:/左|ひだり/.test(dir)?-90:/後|うしろ/.test(dir)?180:0;
      const angle=Math.round((owner.yaw+turn)/45)*Math.PI/4;
      delta=[Math.round(-Math.sin(angle)),Math.round(Math.cos(angle))];
    }
    center.x+=delta[0]*distance;center.z+=delta[1]*distance;
    return {center};
  }
  function workCommand(task,material){
    if(![task.x,task.y,task.z].every(Number.isSafeInteger)||Math.abs(task.x)>30000000||Math.abs(task.z)>30000000||task.y<1||task.y>255)return null;
    const loc=[task.x,task.y,task.z].join(' ');
    if(task.op==='dig')return '/setblock '+loc+' minecraft:air 0 destroy';
    if(task.op==='place'&&commandBlocks[material])return '/setblock '+loc+' minecraft:'+commandBlocks[material]+' 0 keep';
    return null;
  }

  function plain(c){if(typeof c==='string')return c;if(Array.isArray(c))return c.map(plain).join('');if(!c||typeof c!=='object')return '';
    return String(c.text||'')+(c.extra?plain(c.extra):'');}
  function playerChat(raw){
    let c;try{c=JSON.parse(raw);}catch{return null;}
    // Translation components may be nested in the server's extra/array.
    // A player message is authenticated by the server's sender component,
    // never by a name written inside the chat body.
    function find(v,depth=0){
      if(!v||depth>12||typeof v!=='object')return null;
      if(Array.isArray(v)){for(const a of v){const m=find(a,depth+1);if(m)return m;}return null;}
      if(v.translate==='chat.type.text'&&Array.isArray(v.with)&&v.with.length>=2){
        const sender=plain(v.with[0]).replace(/§[0-9a-fk-or]/ig,'').trim();
        if(/^[A-Za-z0-9_]{1,16}$/.test(sender))return {name:sender,message:plain(v.with[1])};
        return null;
      }
      return find(v.extra,depth+1);
    }
    return find(c);
  }
  // First classify the whole utterance. A topic match only identifies what
  // someone is talking about; it never grants permission to run a job.
  const stops=/^(?:あっ?|今すぐ|一旦|いったん|ちょっと|全部|すぐ|もう|作業を?|それ|やっぱり?|今の|その|を|で|[ ,])*(?:止めて|止まって|とめて|とまって|待って|待機(?:して)?|動かないで|中断(?:して)?|ストップ|中止(?:して)?|キャンセル(?:して)?|やめて|やめよう|やめろ|やめといて|ついてこないで|なしでいい|いいや|もういい|stop|stay)(?:くれる|ください|よ|ね|な|や|ほしい|下さい|おいて|くれ|もらえる|もらっていい)*[!?。]*$/i;
  const negated=/(?:し|やら|掘ら|壊さ|建て|置か|切ら|作ら|造ら|集め|来|ついて来|動か|やん|入れ|使わ)(?:ないで|なくて|ない(?:よ|ね|$)|んといて)|禁止|すんな|しないこと|やめて|ほしくない/;
  const report=/昨日|きのう|先日|この前|前回|去年|昔|かつて|さっき.*(?:した|やった|頼んだ)|[「『"“””」』]|(?:って|と)(?:言|書|聞|頼|話|いう|呼)|(?:して|建てて|置いて|作って|掘って)(?:た|いた|あった|くれた|ほしかった)|(?:した|やった|作った|掘った|置いた|建てた|だった|してる|している)(?:んだ|んや|よ|ね|な|で|けど|だけ|わ|ぞ|かな)*[!。]*$/;
  const deferred=/あとで|後で|いつか|そのうち|明日|来週|今度|みんなで|一緒に.*しよう|あとから|の予定|つもり|しよう|しよっ|しませんか|作ろう|建てよう|やろう|置こう|掘ろう|たいな|したい|したら|だったら|できたら|ならば|とかどう|しなくても|の話|するかも/;
  const workEnd=/(?:(?:を|で|に|の|から|って|、|,|^)?(?:お願い(?:します|したい)?|たのむ|頼む|頼みたい|よろしく)|やって|して|しといて|やっといて|始めて|始めろ|つくって|作って|造って|作れ|建てて|たてて|建てろ|建てといて|作っといて|置いて|おいて|置いといて|置け|掘って|ほって|掘れ|並べて|切って|立てて|伐って|敷いて|敷き詰めて|集めて|取って|採って|壊して|どけて|取り除いて|手伝って|ならして|変えて|ちょうだい)(?:くれ|ください|下さい|ほしい|欲しい|もらいたい|貰いたい|ね|よ|や|な|おいて|くれない|くれる|もらえる|くれへん|くれん|くれますか|もらえますか|もらっていい|もらってもいい|もらえない|かな|んだけど|んやけど)*[!。]*$/;
  const siteWords=/ここ|そこ|目の(?:前|まえ)|正面|(?:俺|自分|僕|私|ぼく|主)の前|前に|足元|この辺|真上|真下|右|左|うしろ|後ろ|視線|照準|見てる|見ている|座標|~|\d+[,\s]+[+\-\d]|[xX]\s*[:=]?\s*[-\d]+.*[yY]/;
  const affirmative=/^(?:じゃあ|それなら|なら|では|ほな)?[, ]*(?:それで|そのまま|その場所で|その通りに)?(?:お願い(?:します)?|頼む|やって(?:みて)?|始めて|進めて|そうして|よろしく)[!。]*$/;
  const questionWords=/でき[るそま]|できんの|出来る|方法|やり方|どうや[っる]|作れる|建てられる|建てれる|置ける|足り[るそな]|何(?:個|マス|ブロック|が必要)|どれくらい|どのくらい|いくつ|必要|広さは|可能|[?]|どう思う|どんな|作り方|教えて|おすすめ|どうかな|やるの$|できますか|だろうか/;
  function speechAct(s,kind,material){
    if(stops.test(s))return 'stop';
    if(report.test(s))return 'chat';
    if(negated.test(s))return 'negative';
    if(deferred.test(s))return 'proposal';
    if(/説明|相談|報告|想像|練習|真似|話を|話して|と言った|みたいな|例えば|例え[ば話]|代わりに言|試しに言|予定|もし[、,も]?|つもり|仮定|意味|頼んだら|頼んで|してほしくない|してみたい|してみよう|やってみよう|今はいい|なくていい|必要ない/.test(s))return 'chat';
    if(questionWords.test(s.replace(/できるだけ/g,'')))return 'question';
    if(/(?:思う|話して|考えて|好き|嫌い|楽しい|うれしい|よかった|したこと|仮に|もしも|例えば|ふり|つもり|かどうか|って感じ|の意味|でしょ|について|と言われ|と頼まれ)/.test(s))return 'chat';
    if(workEnd.test(s)||affirmative.test(s))return 'request';
    // Short, fully specified construction orders. Destructive operations
    // always need an imperative, even if a site and size have been mentioned.
    const object=s.split(/[にへ]/).at(-1).trim().replace(/(?:を|で)?[!。]*$/,'');
    if(siteWords.test(s)&&material&&(
      (kind==='place'&&object===blockNames[material][0])||
      (kind==='house'&&/^(?:木|木材|板材|石|丸石|レンガ|石レンガ|れんが|ガラス|土|原木|砂岩)(?:の|で)(?:小屋|家)$/.test(object))
    ))return 'request';
    return 'fragment';
  }
  const features=[
    ['house',/家(?!族|具|庭)|小屋|おうち|お家|住宅|拠点|住める|住処|雨宿り|寝泊まり|避難所|雨風|住む場所|屋根付き|house|build/i],
    ['wall',/壁|塀|かべ|目隠し/],['pillar',/柱|はしら/],['floor',/床|ゆか|敷き詰め/],
    ['line',/並べ|一列|まっすぐ|一直線/],['platform',/足場|platform/i],
    ['flatten',/整地|平[ら坦]|たいら|地面.*なら|土地.*なら|でこぼこ|凸凹|flatten/i],
    ['place',/置[いきけくこ]|(?:^|[^て])おいて|設置|置ける|置かず|松明.*立て/],
    ['dig',/壊[しせす]|どけて|取り除|撤去/],
    ['wood',/伐採|木こり|木.*(?:切|伐|取|集|欲|ほし)|(?:切|伐|集め).*木|wood|chop/i],
    ['mine',/採掘|採って|掘[っりるれ]|ほって|鉱石|(?:石|鉄|ダイヤ|金|石炭|レッドストーン|エメラルド|ラピスラズリ).*(?:集め|取って|ほし|欲し)|mine/i],
    ['craft',/クラフト|(?:板材|棒|作業台).*(?:作|つく)|(?:作って|つくって).*(?:板材|棒|作業台)/],
  ];
  const buildingKinds=new Set(['house','wall','pillar','line','floor','platform','place']);
  const labels={demolish:'取り壊し',excavate:'一層の掘削',house:'家',wall:'壁',pillar:'柱',floor:'床',line:'ブロックの列',platform:'足場',place:'設置',dig:'撤去',mine:'採掘',wood:'木材集め',flatten:'整地'};
  function understand(message){
    const text=requestText(message);
    const s=text.replace(/(して|やって|建てて|置いて|作って|掘って)(?:くれ(?:る|ない)|もらえ(?:る|ない)|もらって(?:も)?いい|くれへん|くれん)(?:かな|か)?\?*$/,'$1お願い');
    let kind=features.find(([,re])=>re.test(s))?.[0];
    const target=s.split(/(?:ではなく|じゃなく(?:て)?|の代わりに)/).at(-1);
    let material=namedBlock(target);
    if(!material&&buildingKinds.has(kind)){
      if(/ダイヤ(?:モンド)?(?:の|で|を|製)/.test(target))material=57;
      else if(/鉄(?:の|で|を|製)/.test(target))material=42;
      else if(/金(?:の|で|を|製)/.test(target))material=41;
    }
    if(/取り壊|解体|壊[しせす]|どけて|取り除|撤去/.test(target)||material&&/取って|採って|掘って/.test(target)&&!['wood','mine'].includes(kind))kind='dig';
    if(kind==='craft'&&/作業台/.test(s)&&/目の前|そこに|ここに|座標|見てる|右に|左に/.test(s))kind='place';
    if(!kind&&material&&!/集め|取って|持って|渡して|ちょうだい/.test(s)&&/(?:ここ|そこ|目の前|足元|右|左|に|へ|~|\d+[, ]|見てる)/.test(s))kind='place';
    if(!kind&&/建築|建てて|作って|つくって|造って|建てたい|何か建|作業して|何.*(?:建て|作れ)/.test(s))kind='unspecified';
    if(kind==='dig'&&/家|小屋|建物/.test(s))kind='demolish';
    if((kind==='mine'||kind==='dig')&&/\d+\s*[xX×*]\s*\d+/.test(s))kind='excavate';
    const act=speechAct(s,kind,material);
    return {text:s,kind,material,act,query:act==='question',order:act==='request'};
  }
  function intent(message){
    const {text:s,kind,act,order}=understand(message);
    if(act==='stop'||act==='negative')return 'stay';
    if(act==='proposal'||act==='chat')return 'discussion';
    if(/作業.*(?:状況|進捗|どう)|進捗|残り|あとどれ|終わった|どこまで|今.*(?:して|やって|やっ)る|job status/i.test(s))return 'jobstatus';
    if(/持ち物|インベントリ|inventory|何.*持って/i.test(s))return 'inventory';
    if(/何ができ|使い方|ヘルプ|help/i.test(s))return 'help';
    if(kind&&act==='question')return 'help';
    if(act!=='question'){
      if(/^(?:作業を?|その作業を?|さっきの作業を?)?(?:再開(?:して)?|続けて|つづけて|resume)[ねよ!。]*$/i.test(s))return 'resume';
      if(/^(?:自立(?:生活|サバイバル)?|自動生活|自動)(?:モード)?(?:は|を|に)?(?:なし|オフ|やめて|解除|止めて)(?:にして|して)?[!。]*$|^auto off$/i.test(s))return 'autoOff';
      if(/^(?:(?:自立(?:生活|サバイバル)?|自動生活)(?:モード)?(?:を|で|に)?(?:して|開始して|始めて|やって|お願い|オンにして|ONにして)|自分でサバイバルして|auto survival)(?:ね|よ|ください|くれ|ほしい|欲しい|お願い)*[!。]*$/i.test(s))return 'autoOn';
      if(/^(?:こっちに|僕のところに|ここに)?(?:tp|テレポート|ワープ)(?:して|してきて|お願い)[!。]*$/i.test(s))return 'tp';
      if(order&&kind)return kind;
      if(/^(?:俺を|私を|僕を)?(?:守って|護衛して|助けて|guard|protect)[ねよ!。]*$/i.test(s))return 'guard';
      if(/^(?:上を向いて|顔を上げて|こっちを?見て|こっち向いて|こちらを?向いて|look)[ねよ!。]*$/i.test(s))return 'look';
      if(/^(?:また|僕に|私に|俺に|後ろから|これから|ずっと|一緒に)*(?:ついて(?:きて|来て|おいで)|こっち(?:に)?(?:来て|きて)|おいで|追従して|follow|come)(?:ね|よ|ください|くれ|ほしい|欲しい|お願い)*[!。]*$/i.test(s))return 'follow';
    }
    if(/体力|お腹|空腹|元気|health|status|状況/i.test(s))return 'status';
    if(!kind&&/どこにいる|今どこ|^(?:今の|現在の)?座標[は?]*$|今の位置|coords/i.test(s))return 'coords';
    if(/ありがとう|ありがと|助かった|サンキュー|おおきに|あざす|thanks/i.test(s))return 'thanks';
    if(/こんにちは|こんちは|こんばんは|おはよ|やっほ|よろしく|こんちゃ|ただいま|おーい|hello|^hi$/i.test(s)||!s)return 'hello';
    return 'talk';
  }
  // Extract independent constraints first. Resolve anaphora against just
  // the owner's last request, never another player's chat or a different world.
  function dimensions(text,kind,prior){
    const pair=text.match(/(\d+)\s*[xX×*]\s*(\d+)/);
    const length=text.match(/(?:横|幅|長さ|一辺)(?:が|は|の)?\s*(\d+)/);
    const height=text.match(/(?:高さ|縦)(?:が|は|の)?\s*(\d+)/);
    const count=text.replace(/\d+\s*(?:マス|ブロック)(?:先|前|右|左|後ろ)/g,'').match(/(\d+)\s*(?:個|本|段|つ|マス四方|ブロック分)/);
    const value=count?Number(count[1]):null;
    const size=pair?+pair[1]:length?+length[1]:/小さ|ちっちゃ/.test(text)?3:/大き|広め|でか/.test(text)?9:prior?.size??5;
    const high=height?+height[1]:pair?+pair[2]:prior?.height??3;
    if(kind==='pillar'){
      const pole=text.match(/(\d+)\s*マスの(?:高さの)?柱/);
      return {size:1,height:height?high:pole?+pole[1]:value??prior?.height??4};
    }
    if(kind==='wall')return {size,height:high};
    if(kind==='line')return {size:value??size,height:1};
    if(kind==='floor')return {size,height:pair?high:size};
    if(['mine','wood'].includes(kind))return {size:5,limit:value??prior?.limit};
    if(kind==='place'&&value>1)return {error:'何個も置くなら、どんな並べ方にしよう？'};
    if(kind==='house'&&height)return {error:'家の高さは普通の家が3マス、窓付きが5マスだよ。どんな形にしたい？'};
    return {size:pair&&high!==size?0:size};
  }
  function shapeJob(world,plan){
    const {kind,center,size,height,material,yaw}=plan;
    if(size<1||size>13||height<1||height>13)return {error:'幅と高さはそれぞれ1〜13マスに収めてほしいな。'};
    const tasks=[],axis=Math.round((yaw||0)/90)*Math.PI/2;
    const dx=Math.round(Math.cos(axis)),dz=Math.round(Math.sin(axis));
    const width=kind==='place'||kind==='dig'?1:size;
    const rows=kind==='floor'?height:1,levels=kind==='pillar'||kind==='wall'?height:1;
    for(let h=0;h<levels;h++)for(let row=0;row<rows;row++)for(let col=0;col<width;col++){
      const offset=col-Math.floor((width-1)/2),depth=row-Math.floor((rows-1)/2);
      const x=center.x+offset*dx-depth*dz,y=center.y+h,z=center.z+offset*dz+depth*dx;
      if(y<1||y>255||Math.abs(x)>=30000000||Math.abs(z)>=30000000)return {error:'そこは作業できる範囲を超えているよ。'};
      const id=world.block(x,y,z);
      if(id<0)return {error:'その場所はまだ見えないよ。近くまで一緒に行こう。'};
      if(kind==='dig'){
        if(!natural.has(id)&&!logs.has(id)&&!ores.has(id)&&id!==4)return {error:'そこは空気か、壊すと危ないブロックだよ。'};
        if(material&&id!==material)return {error:'そこに指定のブロックが見当たらないよ。'};
      }else{
        if(id===material)continue;
        if(id!==0)return {error:xyz({x,y,z})+' は埋まってるよ。今のブロックを残して別の場所にしようか？'};
        if(material===50&&!floorBlocks.has(world.block(x,y-1,z)))return {error:'松明を立てるには、下にしっかりしたブロックが必要だよ。'};
      }
      tasks.push({x,y,z,op:kind==='dig'?'dig':'place',expected:id,attempts:0,group:h});
    }
    return {kind,label:labels[kind],tasks,center,size,total:tasks.length,done:0,skipped:0,started:Date.now()};
  }
  const testMode=typeof window==='undefined';
  if(!testMode&&!/^\/play\/(?:index\.html)?$/.test(location.pathname))return;
  const relay=testMode?'ws://localhost/relay/':(location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/relay/';
  class Companion {
    constructor(code,owner,update){
      this.code=code;this.owner=owner;this.update=update;this.mode='stay';this.state='connecting';
      this.world=new World();this.players=new Map();this.entities=new Map();this.fragments=[];
      this.position=null;this.health=20;this.food=20;this.path=[];this.lastPlan=0;this.lastSay=0;
      this.serial=Promise.resolve();this.pendingBytes=0;this.sentLogin=false;
      this.inventory=Array(45).fill(null);this.heldSlot=0;this.job=null;this.workAction=null;
      this.dialogue=[];this.thinking=null;
      this.halted=false;this.tpPending=null;this.tpDenied=false;this.draft=null;this.recentOrder=null;
      this.commands=null;this.promptSent=false;this.lastWorkNotice=0;
      this.chatQueue=[];this.lastReplyAt=0;this.lastSpeaker=null;this.lookUntil=0;this.pendingRequest=null;this.lastPromptAt=0;this.lastOwnerChat=0;
      this.auto=false;this.cursor=null;this.inventoryVersions=Array(45).fill(0);this.cursorVersion=0;this.inventoryAction=0;this.invPending=null;this.craft=null;this.invSync=false;this.activeWindow=0;this.pickups=[];this.eating=null;this.lastFoodAttempt=0;this.resourceParent=null;
    }
    show(text){this.update(text,this.state);}
    start(){
      this.show('共有ワールドに接続中…');
      this.signal=new WebSocket(relay);this.signal.binaryType='arraybuffer';
      this.signal.addEventListener('open',()=>this.signal.send(bytes(0,2,1,short(this.code))));
      this.signal.addEventListener('message',e=>{this.signals=(this.signals||Promise.resolve()).then(()=>this.onSignal(e.data)).catch(err=>this.stop('接続失敗: '+err.message));});
      this.signal.addEventListener('close',()=>{if(!this.negotiated&&!this.ended)this.stop('Relayが切断されました');});
      this.signal.addEventListener('error',()=>{if(!this.negotiated)this.stop('Relay通信エラー');});
      this.timeout=setTimeout(()=>{if(this.state!=='playing')this.stop('参加に失敗しました（タイムアウト）');},25000);
    }
    async onSignal(data){
      if(this.ended)return;const r=new Reader(data instanceof Blob?await data.arrayBuffer():data),type=r.u8();
      if(type===255){r.u8();throw Error(r.large());}
      if(type===0){if(r.u8()!==2||r.u8()!==1)throw Error('握手形式');this.peerId=r.small();return;}
      if(type===1){
        if(!this.peerId||this.pc)throw Error('ICE初期化');
        this.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
        this.candidates=[];
        this.pc.addEventListener('icecandidate',e=>{
          if(e.candidate)this.candidates.push({candidate:e.candidate.candidate,sdpMLineIndex:e.candidate.sdpMLineIndex||0});
        });
        this.dc=this.pc.createDataChannel('lan');this.dc.binaryType='arraybuffer';
        this.dc.addEventListener('open',()=>{this.channelOpen=true;this.channelReady();});
        this.dc.addEventListener('close',()=>{if(!this.ended)this.stop('ワールドから切断されました');});
        this.dc.addEventListener('message',e=>{
          const n=e.data.byteLength||e.data.size||0;this.pendingBytes+=n;
          if(this.pendingBytes>8*1024*1024){this.stop('受信量が上限を超えました');return;}
          this.serial=this.serial.then(()=>this.receive(e.data)).catch(err=>this.stop('ゲーム通信エラー: '+err.message)).finally(()=>this.pendingBytes-=n);
        });
        const offer=await this.pc.createOffer();await this.pc.setLocalDescription(offer);
        if(!this.ended)this.signal.send(bytes(4,short(''),long(JSON.stringify({type:offer.type,sdp:offer.sdp}))));
        return;
      }
      if(type===4){
        const id=r.small(),desc=JSON.parse(r.large());if(id!==this.peerId)throw Error('別の接続ID');
        await this.pc.setRemoteDescription(desc);
        await new Promise(resolve=>setTimeout(resolve,750));
        const candidates=this.candidates.length?this.candidates:[{candidate:'',sdpMLineIndex:0}];
        if(!this.ended)this.signal.send(bytes(3,short(''),long(JSON.stringify(candidates))));
        return;
      }
      if(type===3){
        if(r.small()!==this.peerId)throw Error('別の接続ID');
        const list=JSON.parse(r.large());for(const c of list)await this.pc.addIceCandidate(c);
        this.iceComplete=true;this.channelReady();return;
      }
      throw Error('未対応のRelay応答 '+type);
    }
    channelReady(){
      if(this.ended||this.negotiated||!this.channelOpen||!this.iceComplete)return;
      this.negotiated=true;this.state='login';this.show('プレイヤー Chappy としてログイン中…');
      this.signal.send(bytes(5,short(this.peerId)));this.signal.close();
      setTimeout(()=>{if(!this.ended){this.sentLogin=true;this.send(loginPacket());}},500);
    }
    send(p){if(!this.ended&&this.dc?.readyState==='open')this.dc.send(p);}
    async receive(data){
      if(this.ended)return;
      const b=new Uint8Array(data instanceof Blob?await data.arrayBuffer():data);
      if(!b.length||b[0]>2)throw Error('不明なフレーム');
      this.fragments.push(b.subarray(1));
      if(this.fragments.reduce((n,x)=>n+x.length,0)>8*1024*1024)throw Error('大きすぎるパケット');
      if(b[0]===1)return;
      let raw=bytes(...this.fragments);this.fragments=[];
      if(b[0]===2){
        if(raw.length<4)throw Error('圧縮ヘッダー');
        const n=new DataView(raw.buffer,raw.byteOffset,raw.byteLength).getUint32(0);
        if(n>8*1024*1024||typeof DecompressionStream==='undefined')throw Error('圧縮データ非対応');
        raw=new Uint8Array(await new Response(new Blob([raw.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
        if(raw.length!==n)throw Error('圧縮サイズ');
      }
      const r=new Reader(raw),id=r.vint();
      if(this.state==='login'){
        if(id===0)throw Error('ログイン拒否: '+plain(JSON.parse(r.string())).slice(0,100));
        if(id!==2)return;
        this.state='loading';this.show('地形とプレイヤーを読み込み中…');return;
      }
      if(this.state!=='loading'&&this.state!=='playing')return;
      switch(id){
        case 0x00:this.send(packet(0,vi(r.vint())));break;
        case 0x01:
          this.entityId=r.i32();this.gameMode=r.u8();this.dimension=r.i8();
          this.send(packet(0x15,str('ja_JP'),4,0,1,127));break;
        case 0x02:{const raw=r.string(),m=playerChat(raw);if(m)this.chat(m);else this.systemChat(raw);break;}
        case 0x06:
          this.health=r.f32();this.food=r.vint();if(this.health<=0){this.tpPending=null;this.pauseWork('死亡したので作業を一時停止');this.mode='stay';this.path=[];this.say('やられちゃった…。復活するね。');setTimeout(()=>{if(!this.ended)this.send(packet(0x16,vi(0)));},1500);}break;
        case 0x07:this.dropThought();this.built=null;this.confirmation=null;this.pendingRequest=null;this.dialogue=[];this.tpPending=null;this.arrival=null;this.draft=null;this.recentOrder=null;this.cancelWork();this.abortInventory();this.pickups=[];this.eating=null;this.dimension=r.i32();r.u8();this.gameMode=r.u8();this.world.clear();this.entities.clear();this.position=null;this.path=[];break;
        case 0x08:{
          const p={x:r.f64(),y:r.f64(),z:r.f64(),yaw:r.f32(),pitch:r.f32()},f=r.u8(),old=this.position||{x:0,y:0,z:0,yaw:0,pitch:0};
          for(const [i,k] of ['x','y','z','yaw','pitch'].entries())if(f&(1<<i))p[k]+=old[k];
          if(this.tpPending?.sent){
            const {target,destination}=this.tpPending;
            this.tpPending=null;
            if(xyz(p)===xyz(destination)){
              this.arrival={at:Date.now(),pose:target};
              this.show('TP完了・'+xyz(p));
            }
          }
          this.jump=null;this.position=p;this.path=[];this.send(posPacket(p,false));
          // Keep the spawn position acknowledgement exact, then lift the head.
          p.pitch=0;this.aimAt(this.ownerEntity(),true);
          if(this.state!=='playing'){this.state='playing';clearTimeout(this.timeout);this.show('参加成功！ 操作する人：'+this.owner+'。ゲーム内であり／なしを選んでね。');
            this.say('チャッピーだよ。コマンドあり・なしの希望を教えてね。「使っていいよ」「使わないで」みたいに話してくれたら分かるよ。');this.promptSent=true;this.lastPromptAt=Date.now();this.timer=setInterval(()=>{try{this.tick();}catch(err){this.stop('Chappyだけ停止しました：'+(err?.message||'内部エラー'));}},100);}
          break;
        }
        case 0x0c:{const eid=r.vint(),uuid=r.uuid();this.entities.set(eid,{uuid,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32,yaw:r.angle(),pitch:r.angle()});break;}
        case 0x0d:{const id=r.vint(),collector=r.vint();this.entities.delete(id);if(collector===this.entityId)this.pickedUp=(this.pickedUp||0)+1;break;}
        case 0x0e:{const eid=r.vint(),object=r.i8();this.entities.set(eid,{object,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32,spawned:Date.now()});break;}
        case 0x0f:{const eid=r.vint(),mob=r.u8();this.entities.set(eid,{mob,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32});break;}
        case 0x13:{const n=r.vint();if(n>4096)throw Error('entity count');for(let i=0;i<n;i++)this.entities.delete(r.vint());break;}
        case 0x15:case 0x16:case 0x17:{
          const e=this.entities.get(r.vint());if(!e)break;
          if(id!==0x16){e.x+=r.i8()/32;e.y+=r.i8()/32;e.z+=r.i8()/32;}
          if(id!==0x15){e.yaw=r.angle();e.pitch=r.angle();}
          break;
        }
        case 0x18:{
          const e=this.entities.get(r.vint());if(!e)break;
          const next={x:r.i32()/32,y:r.i32()/32,z:r.i32()/32,yaw:r.angle(),pitch:r.angle()};
          // S18 is also a periodic resync. A vanilla relative movement has
          // a signed byte per axis, so a 4+ block jump cannot be one.
          const jumped=['x','y','z'].some(k=>Math.abs(next[k]-e[k])>=4);
          Object.assign(e,next);
          if(jumped&&e.uuid&&this.ownerEntity()===e)this.ownerTeleported('entity',e);
          break;
        }
        case 0x19:{const e=this.entities.get(r.vint());if(e?.uuid)e.yaw=r.angle();break;}
        case 0x21:{const x=r.i32(),z=r.i32(),whole=!!r.u8(),mask=r.u16();this.world.load(x,z,mask,r.take(r.vint()),whole);break;}
        case 0x22:{const x=r.i32(),z=r.i32(),n=r.vint();if(n>65536)throw Error('block count');for(let i=0;i<n;i++){const h=r.u8(),y=r.u8();this.world.change(x*16+(h>>4),y,z*16+(h&15),r.vint());}break;}
        case 0x23:{const p=r.position();this.world.change(p.x,p.y,p.z,r.vint());break;}
        case 0x26:{
          const sky=!!r.u8(),n=r.vint(),chunks=[];if(n>256)throw Error('chunk count');
          for(let i=0;i<n;i++)chunks.push({x:r.i32(),z:r.i32(),mask:r.u16()});
          for(const c of chunks){let count=0;for(let j=0;j<16;j++)if(c.mask&(1<<j))count++;
            this.world.load(c.x,c.z,c.mask,r.take(count*(8192+2048+(sky?2048:0))+256),true);}
          break;
        }
        case 0x09:this.heldSlot=r.u8();break;
        case 0x2b:if(r.u8()===3)this.gameMode=r.f32();break;
        case 0x2d:{this.activeWindow=r.u8();this.send(packet(0x0d,this.activeWindow));this.activeWindow=0;this.abortInventory('別の画面を閉じたよ。');break;}
        case 0x2e:{r.u8();this.activeWindow=0;break;}
        case 0x2f:{const win=r.i8(),slot=r.u16(),item=readSlot(r);if(win===-1&&slot===65535){this.cursor=item;this.cursorVersion++;if(this.invSync)this.invCursorSync=true;}else if(win===0&&slot<45)this.setInv(slot,item);else if(win===-2&&slot<36)this.setInv(slot<9?36+slot:slot,item);if(this.invSync&&this.invItemsSync&&this.invCursorSync)this.invSync=false;break;}
        case 0x30:{const win=r.u8(),n=r.u16();if(n>1024)throw Error('inventory size');if(win===0){for(let i=0;i<n;i++){const item=readSlot(r);if(i<45)this.setInv(i,item);}if(this.invSync)this.invItemsSync=true;}if(this.invSync&&this.invItemsSync&&this.invCursorSync)this.invSync=false;break;}
        case 0x32:{const win=r.i8(),action=r.u16(),accepted=!!r.u8();if(win===0)this.inventoryAck(action,accepted);break;}
        case 0x38:{
          const action=r.vint(),n=r.vint();if(n>1024)throw Error('player count');
          for(let i=0;i<n;i++){
            const uuid=r.uuid();
            if(action===0){const name=r.string(),np=r.vint();if(np>64)throw Error('profile count');
              for(let j=0;j<np;j++){r.string();r.string();if(r.u8())r.string();}
              r.vint();r.vint();if(r.u8())r.string();this.players.set(uuid,name);}
            else if(action===1||action===2)r.vint();else if(action===3){if(r.u8())r.string();}else if(action===4)this.players.delete(uuid);
            else break;
          }break;
        }
        case 0x40:throw Error('退出: '+plain(JSON.parse(r.string())).slice(0,100));
      }
    }
    say(message,priority=this.responding===true){
      if(this.state!=='playing'||this.ended)return false;
      // Generated conversational text must never enter the command channel.
      const text=String(message).replace(/[\u0000-\u001f\u007f§]/g,' ').trim().slice(0,95);
      if(!text||text.normalize('NFKC').startsWith('/'))return false;
      // Never silently throw away a reply just because a status or greeting
      // was sent a moment earlier. User replies go ahead of progress updates.
      if(priority){
        if(this.lastSpeaker===this.owner){
          this.dialogue.push({チャッピー:text});this.dialogue=this.dialogue.slice(-8);
        }
        if(this.chatQueue.length>=16)this.chatQueue.pop();
        const i=this.chatQueue.findIndex(q=>!q.priority);
        this.chatQueue.splice(i<0?this.chatQueue.length:i,0,{text,priority:true});
      }else if(!this.chatQueue.some(q=>q.text===text)&&this.chatQueue.length<12){
        this.chatQueue.push({text,priority:false});
      }
      this.flushChat();return true;
    }
    flushChat(){
      if(this.state!=='playing'||this.ended||!this.chatQueue.length||Date.now()-Math.max(this.lastSay,this.lastCommand||0)<1100)return false;
      const next=this.chatQueue.shift();this.lastSay=Date.now();
      this.send(packet(1,str(next.text)));return true;
    }
    playerEntity(name){
      if(!name)return null;
      const lower=String(name).toLowerCase();
      for(const e of this.entities.values())if(e.uuid&&this.players.get(e.uuid)?.toLowerCase()===lower)return e;
      return null;
    }
    aimAt(target,instant=false){
      const p=this.position;if(!p)return;
      let yaw=p.yaw||0,pitch=0;
      if(target){
        const dx=target.x-p.x,dz=target.z-p.z,h=Math.hypot(dx,dz);
        if(h>.15){yaw=Math.atan2(-dx,dz)*180/Math.PI;pitch=clamp(-Math.atan2(target.y-p.y,h)*180/Math.PI,-25,25);}
      }
      const delta=((yaw-(p.yaw||0)+540)%360)-180;
      p.yaw=instant?yaw:(p.yaw||0)+clamp(delta,-24,24);
      p.pitch=instant?pitch:(p.pitch||0)+clamp(pitch-(p.pitch||0),-14,14);
    }
    idleLook(){
      if(this.workAction||this.eating)return;
      const speaker=Date.now()<this.lookUntil?this.playerEntity(this.lastSpeaker):null;
      this.aimAt(speaker||this.ownerEntity());
    }


    setInv(index,item){this.inventory[index]=item;this.inventoryVersions[index]=(this.inventoryVersions[index]||0)+1;}
    inventoryClick(step){
      if(this.invPending||this.invSync||this.activeWindow!==0)return false;
      const predicted=predictClick(this.inventory,this.cursor,step);if(!predicted)return false;
      this.inventoryAction=(this.inventoryAction+1)&65535;
      const action=this.inventoryAction,versions=predicted.changes.map(([i])=>this.inventoryVersions[i]);
      this.invPending={action,predicted,versions,cursorVersion:this.cursorVersion,deadline:Date.now()+3000};
      this.send(inventoryClickPacket(step.slot,step.button,action,step.mode||0,predicted.expected));return true;
    }
    inventoryAck(action,accepted){
      const p=this.invPending;if(!p||p.action!==action)return;
      this.invPending=null;
      if(!accepted){
        this.invSync=true;this.invItemsSync=false;this.invCursorSync=false;this.craft=null;
        this.send(packet(0x0f,0,int16(action),1));
        this.pauseWork('持ち物の同期がずれたので、ゲーム側の再同期を待つね。');return;
      }
      p.predicted.changes.forEach(([i,item],k)=>{if(this.inventoryVersions[i]===p.versions[k])this.setInv(i,item);});
      if(this.cursorVersion===p.cursorVersion){this.cursor=p.predicted.cursor;this.cursorVersion++;}
      if(this.craft){this.craft.steps.shift();this.craft.started=Date.now();}
    }
    abortInventory(reason){
      this.craft=null;
      if(this.invPending){this.invSync=true;this.invItemsSync=false;this.invCursorSync=false;this.invPending=null;}
      if(reason)this.show(reason);
    }
    beginCraft(kind){
      if(this.craft||this.invPending||this.invSync||this.cursor)return false;
      const plan=craftPlan(this.inventory,kind);if(!plan)return false;
      this.craft=plan;this.show('クラフト中：'+({planks:'板材',sticks:'棒',table:'作業台'}[kind]));return true;
    }
    swapToHotbar(predicate){
      if(this.craft||this.invPending||this.invSync||this.cursor)return false;
      const source=this.inventory.findIndex((s,i)=>i>=9&&i<=35&&s&&predicate(s));
      if(source<0)return false;
      let index=this.inventory.slice(36,45).findIndex(s=>!s);if(index<0)index=this.heldSlot||0;
      return this.inventoryClick({slot:source,button:index,mode:2});
    }
    inventoryTick(){
      if(this.invPending){
        if(Date.now()>this.invPending.deadline){this.abortInventory('持ち物の応答待ちで停止');this.pauseWork('持ち物の操作が確認できないので作業を止めたよ。');}
        return true;
      }
      if(this.invSync)return true;
      const c=this.craft;
      if(c){
        const step=c.steps[0];
        if(!step){this.craft=null;this.show('クラフト完了');return true;}
        if(step.ifCursor&&!this.cursor){c.steps.shift();c.started=Date.now();return true;}
        if(step.waitOutput){
          const output=this.inventory[0];
          if(output&&output.id===step.id&&output.count===step.count){c.steps.shift();c.started=Date.now();}
          else if(Date.now()-c.started>3500){this.craft=null;this.pauseWork('クラフト結果を確認できなかったよ。材料は持ち物に戻すね。');this.send(packet(0x0d,0));}
          return true;
        }
        if(!this.inventoryClick(step)){this.craft=null;this.pauseWork('クラフトを安全に続けられなかったよ。');this.send(packet(0x0d,0));}
        return true;
      }
      if(this.cursor){
        const slot=this.inventory.findIndex((s,i)=>i>=9&&i<=44&&!s);
        if(slot>=0)this.inventoryClick({slot,button:0});
        return true;
      }
      return false;
    }
    markPickup(task){
      if(this.commands===true&&!this.job?.normalOnly&&!this.auto&&this.job?.kind!=='wood'&&this.job?.kind!=='mine')return;
      this.pickups.push({x:task.x+.5,y:task.y+.5,z:task.z+.5,until:Date.now()+18000});
      this.pickups=this.pickups.slice(-16);
    }
    pickupTick(){
      const now=Date.now();this.pickups=this.pickups.filter(p=>p.until>now);
      if(!this.pickups.length)return false;
      let target=null,gap=Infinity;
      for(const e of this.entities.values())if(e.object===2&&this.pickups.some(p=>dist(e,p)<2.4)){
        const d=dist(e,this.position);if(d<gap&&d<12){gap=d;target=e;}
      }
      if(!target||gap<.85)return false;
      if(now-(this.lastPickupPlan||0)>650){
        this.lastPickupPlan=now;this.path=route(this.world,this.position,target,0);
      }
      return this.movePath();
    }
    eatTick(){
      if((this.gameMode&7)!==0){this.eating=null;return false;}
      const now=Date.now();
      if(this.eating){
        const a=this.eating;
        if(this.food>a.food||this.inventory[36+a.slot]?.count<a.count||!this.inventory[36+a.slot]){this.eating=null;this.show('食事完了');return false;}
        if(now>a.deadline){this.send(digPacket(5,{x:0,y:0,z:0},0));this.eating=null;return false;}
        return true;
      }
      if(this.food>15||now-this.lastFoodAttempt<4500)return false;
      const item=this.inventory.slice(36,45).map((s,index)=>({s,index})).filter(({s})=>s&&foods.has(s.id)).sort((a,b)=>Math.abs((20-this.food)-foods.get(a.s.id))-Math.abs((20-this.food)-foods.get(b.s.id)))[0];
      if(!item)return this.swapToHotbar(s=>foods.has(s.id));
      if(this.workAction)this.cancelAction();
      this.selectSlot(item.index);this.lastFoodAttempt=now;this.eating={slot:item.index,count:item.s.count,food:this.food,deadline:now+4000};
      this.send(foodPacket(item.s));this.show('食事中…');return true;
    }
    returnFromResources(){
      if(!this.resourceParent)return false;
      this.job=this.resourceParent;this.resourceParent=null;this.mode='work';this.path=[];this.show(this.workStatus());return true;
    }
    resourceTick(kind){
      if(kind==='place'){
        if(this.job?.strict){
          const id=this.job.tasks[0]?.material||this.job.material;
          return this.swapToHotbar(s=>s.id===id);
        }
        if(this.swapToHotbar(s=>materials.has(s.id)&&!logs.has(s.id)))return true;
        if(this.beginCraft('planks'))return true;
        if(this.swapToHotbar(s=>materials.has(s.id)))return true;
        if(this.auto&&!this.resourceParent){
          const j=nearbyNaturalLogs(this.world,this.position);
          if(j.tasks?.length){this.resourceParent=this.job;this.job=j;this.job.material=5;this.job.normalOnly=true;this.job.autoResource=true;this.path=[];this.show('建材集め中：原木');return true;}
        }
      }else{
        const id=this.job?.tasks[0]?.expected||1,min=requiredPick(id);
        if(this.swapToHotbar(s=>pickaxes.get(s.id)>=min))return true;
      }
      return false;
    }
    evadeDanger(){
      if(!this.auto)return false;
      const p=this.position,now=Date.now();
      let threat=null,d=Infinity;
      for(const e of this.entities.values())if(dangerMobs.has(e.mob)&&dist(p,e)<d){d=dist(p,e);threat=e;}
      if(threat&&d<(threat.mob===50?8:4.5)){
        if(this.workAction)this.cancelAction();
        if(this.eating){this.send(digPacket(5,{x:0,y:0,z:0},0));this.eating=null;}
        if(now-(this.lastEscape||0)>800){
          this.lastEscape=now;
          const candidates=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dz])=>({x:Math.floor(p.x)+dx*5+.5,y:Math.round(p.y),z:Math.floor(p.z)+dz*5+.5})).filter(t=>dist(t,threat)>d+1);
          candidates.sort((a,b)=>dist(b,threat)-dist(a,threat));
          for(const t of candidates){const path=route(this.world,p,t,0);if(path.length){this.path=path;break;}}
        }
        this.movePath();if(now-(this.lastDangerMessage||0)>12000){this.lastDangerMessage=now;this.say('敵が近いから、安全な場所へ避難するね。');}
        return true;
      }
      return false;
    }
    survivalTick(){
      const p=this.position,now=Date.now();
      if(!this.auto)return (this.mode==='work'||this.mode==='stay')&&!this.workAction&&this.pickupTick();
      if(this.pickupTick())return true;
      if(this.mode==='work')return false;
      if(this.mode!=='auto')return false;
      if(this.health<=6){if(now-(this.lastWarning||0)>15000){this.lastWarning=now;this.say('体力が少ないよ。安全な所で休むね。');}return true;}
      if(this.food<=12&&totalItem(this.inventory,s=>foods.has(s.id))===0){
        let target=null,gap=Infinity;
        for(const [id,e] of this.entities)if(foodMobs.has(e.mob)&&dist(p,e)<gap&&dist(p,e)<12){target={id,e};gap=dist(p,e);}
        if(target){
          if(gap<2.3&&lineClear(this.world,eye(p),{x:target.e.x,y:target.e.y+.7,z:target.e.z})&&now-(this.lastHunt||0)>900){
            this.lastHunt=now;this.faceTask({x:target.e.x,y:target.e.y+.7,z:target.e.z});this.send(packet(0x0a));this.send(packet(2,vi(target.id),vi(1)));this.markPickup(target.e);return true;
          }
          if(now-(this.lastHuntPlan||0)>900){this.lastHuntPlan=now;this.path=route(this.world,p,target.e,1);}
          if(this.movePath())return true;
        }
        if(now-(this.lastWarning||0)>18000){this.lastWarning=now;this.say('食料が足りないよ。安全に取れる食料を探しているよ。');}return true;
      }
      if(totalItem(this.inventory,s=>s.id===5)<8&&this.beginCraft('planks'))return true;
      if(totalItem(this.inventory,s=>logs.has(s.id)||s.id===5)<12&&now-(this.lastAutoJob||0)>12000){
        this.lastAutoJob=now;const j=nearbyNaturalLogs(this.world,p);
        if(j.tasks?.length){this.job=j;this.job.normalOnly=true;this.job.autoResource=true;this.mode='work';this.show('自立生活：木材集め');return true;}
      }
      return true;
    }

    ownerEntity(){
      const tracked=this.playerEntity(this.owner);
      if(this.arrival){
        if(tracked||Date.now()-this.arrival.at>30000)this.arrival=null;
        else return this.arrival.pose;
      }
      return tracked;
    }
    ownerTeleported(source,target){
      if(this.ended||this.state!=='playing'||!this.position||this.health<=0)return;
      this.pendingRequest=null;this.draft=null;this.confirmation=null;this.dropThought();
      if(this.mode!=='follow'||this.commands!==true||this.halted||this.tpDenied){
        if(source==='host'||source==='entity')this.arrival=null;
        if(source==='manual')this.say(!this.commands?'コマンドなしではTPできないよ。':'今は追従中じゃないのでTPしないよ。');
        return;
      }
      if(!target||![target.x,target.y,target.z].every(Number.isFinite))return;
      const now=Date.now();
      if(this.lastTpTarget&&dist(target,this.lastTpTarget)<.2&&now-this.lastTpEvent<1800)return;
      this.lastTpTarget={...target};this.lastTpEvent=now;
      this.cancelAction();this.pickups=[];this.arrival=null;
      this.tpPending={created:now,target:{...target},terrain:new World()};
    }
    tpTick(){
      const q=this.tpPending,now=Date.now();
      if(!q)return false;
      if(this.mode!=='follow'||this.commands!==true||this.halted){this.tpPending=null;return false;}
      if(now-q.created>7000){
        this.tpPending=null;
        this.say(q.sent?'TPの到着を確認できなかったよ。':'安全な足場が確認できなかったから、ここで待つよ。');return false;
      }
      if(q.sent||now-q.created<250||now-Math.max(this.lastCommand||0,this.lastSay)<1100)return true;
      const destination=landing(q.terrain,q.target)||landing(this.world,q.target);
      if(!destination)return true;
      q.destination=destination;
      if(!this.command('/tp '+xyz(destination))){this.tpPending=null;return false;}
      q.sent=true;this.lastCommand=now;
      return true;
    }
    systemChat(raw){
      let c;try{c=JSON.parse(raw);}catch{return;}
      // A chat notification alone never identifies a safe destination.
      if(/^commands\.(generic\.(permission|notFound|usage|player\.notFound)|tp\.(notSameDimension|usage))$/.test(c?.translate||'')){
        if(this.tpPending?.sent){
          this.tpPending=null;this.tpDenied=true;
          this.say('TPできなかったよ。共有設定の Allow Cheats と同じ世界にいるかを確認してね。');return;
        }
        if(this.workAction?.phase==='command')this.pauseWork('コマンドの権限がないみたい。「コマンドなし」にしてから「再開」で続けられるよ。');
      }
    }
    command(text){
      if(this.commands!==true||!this.owner||this.state!=='playing')return false;
      const q=this.tpPending,a=this.workAction;
      const selfTP=this.mode==='follow'&&q?.destination&&!q.sent&&text==='/tp '+xyz(q.destination);
      const block=this.mode==='work'&&a?.phase==='command'&&this.job?.tasks[0]===a.task&&text===workCommand(a.task,a.material);
      if(this.halted||!selfTP&&!block)return false;
      this.send(packet(1,str(text)));return true;
    }
    selectSlot(index){
      if(index<0||index>8)return false;
      if(this.heldSlot!==index){this.send(packet(9,int16(index)));this.heldSlot=index;}
      return true;
    }
    cancelAction(){
      const a=this.workAction;
      if(a&&a.phase==='dig')this.send(digPacket(1,a.task,a.face));
      this.workAction=null;this.path=[];this.lastPlan=0;
    }
    cancelWork(){
      this.cancelAction();this.job=null;this.resourceParent=null;if(this.mode==='work')this.mode='stay';
    }
    pauseWork(reason){
      this.cancelAction();this.auto=false;this.pickups=[];
      if(this.job){
        this.job.paused=true;this.job.reason=reason;
        reason+=' '+this.job.done+'/'+this.job.total+'完了、残り'+this.job.tasks.length+'。';
      }
      this.mode='stay';this.show('作業一時停止：'+reason);this.say(reason);
    }
    workStatus(){
      const j=this.job;
      if(j&&!j.tasks.length)return j.label+(j.skipped?'は一部未完了だよ。':'は終わったよ。')+j.done+'/'+j.total+' 完了、見送り'+j.skipped+'。';
      return j?j.label+'：'+j.done+'/'+j.total+' 完了・残り'+j.tasks.length+'・見送り'+j.skipped+(j.paused?'（一時停止中）':'（作業中）'):'今は作業していないよ。';
    }
    remember(plan){
      this.draft={...plan,until:Date.now()+90000};
    }
    stopOrders(localEcho=false){
      const j=this.job;
      const progress=j?.tasks.length?' '+j.done+'/'+j.total+'完了、残り'+j.tasks.length+'。':'';
      this.dropThought();this.cancelWork();
      this.mode='stay';this.auto=false;this.halted=true;
      this.tpPending=null;this.pendingRequest=null;this.confirmation=null;
      this.draft=null;this.recentOrder=null;this.pickups=[];this.chatQueue=[];
      if(this.eating)this.send(digPacket(5,{x:0,y:0,z:0},0));
      this.eating=null;
      // Close the inventory normally. Any already-sent click may still
      // receive an acknowledgement but must not trigger the next step.
      if(this.craft||this.cursor||this.invPending)this.send(packet(0x0d,0));
      this.craft=null;this.path=[];
      this.show('停止中'+progress);
      if(localEcho){this.stopEcho={at:Date.now(),progress};return;}
      const early=this.stopEcho;this.stopEcho=null;
      this.say('止めたよ。'+(progress||(early&&Date.now()-early.at<10000?early.progress:''))+'次の依頼まで待つね。');
    }
    needs(j){
      const counts=new Map();
      for(const t of [...j.tasks,...(j.reserved||[])])if(t.op==='place'){
        const id=t.material||j.material;
        counts.set(id,(counts.get(id)||0)+1);
      }
      const summary=[],missing=[];
      for(const [id,n] of counts){
        const name=blockNames[id]?.[0]||'建材',have=totalItem(this.inventory,s=>s.id===id);
        summary.push(name+n+'個');
        if(!this.commands&&have<n)missing.push(name+'があと'+(n-have)+'個');
      }
      if(!this.commands){
        const tier=Math.max(0,...j.tasks.map(t=>t.op==='dig'&&requiresPick(t.expected)?requiredPick(t.expected):0));
        if(tier&&!totalItem(this.inventory,s=>pickaxes.get(s.id)>=tier))missing.push(['','木以上','石以上','鉄以上','ダイヤ'][tier]+'のツルハシが');
      }
      return {summary:summary.join('、'),missing:missing.join('、')};
    }
    preflight(j){
      const {missing}=this.needs(j);
      if(missing)return missing+'必要だよ。渡してから「再開」と言ってね。';
      const p=this.position;
      if(!this.commands&&(!p||!this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))))return '足場が安定していないよ。';
      if(j.tasks.some(t=>this.world.block(t.x,t.y,t.z)!==t.expected))return '計画時から地形が変わったよ。範囲をもう一度教えて。';
      if(!this.commands&&j.tasks.length){
        const first=j.tasks[0];
        if(!reach(this.world,p,first)&&!workRoute(this.world,p,first).length)return '最初の作業場所まで安全に歩けないよ。通り道を空けてね。';
      }
      return '';
    }
    // Confirmation is bound to the actual affected positions and original
    // block IDs. Re-planning after an edit requires a fresh confirmation.
    fingerprint(j){
      return JSON.stringify([this.dimension,this.commands,j.kind,j.tasks.map(t=>[t.x,t.y,t.z,t.op,t.expected,t.material||j.material])]);
    }
    confirmRisk(j,plan,approval){
      const digs=j.tasks.filter(t=>t.op==='dig');
      if(!digs.length)return false;
      const risky=j.kind==='demolish'||j.kind==='excavate'&&j.size>=5||digs.length>32||
        digs.some(t=>this.built?.blocks.some(b=>b.x===t.x&&b.y===t.y&&b.z===t.z)||likelyStructure(this.world,t));
      if(!risky)return false;
      const fingerprint=this.fingerprint(j);
      if(approval===fingerprint)return false;
      const bound=fn=>['x','y','z'].map(k=>fn(...digs.map(t=>t[k]))).join(' ');
      this.confirmation={plan,fingerprint,expires:Date.now()+45000};this.draft=null;
      this.say((approval?'現場が変わったよ。':'')+bound(Math.min)+' から '+bound(Math.max)+' の範囲で'+digs.length+'個壊すよ。実行していい？');
      return true;
    }
    jobFor(plan){
      const {kind,center,size,material,style,limit}=plan;
      if(!this.position||!center)return {error:'どこで作業しよう？'};
      if(!Object.values(center).every(Number.isSafeInteger)||center.y<1||center.y>255)return {error:'その高さでは作業できないよ。'};
      if(this.world.block(center.x,center.y,center.z)<0)return {error:xyz(center)+' はまだ地形が見えないよ。近くまで一緒に行こう。'};
      if(furnishing.has(material)&&kind!=='place')return {error:blockNames[material][0]+' は建材に使えないよ。何で作ろう？'};
      if(kind==='demolish'||kind==='excavate')return digArea(this.world,plan,this.built);
      if(kind==='house'){
        if(![3,5,7,9,11,13].includes(size))return {error:'今作れる家の幅と奥行きは同じで、3〜13の奇数だよ。'};
        const r=(size-1)/2;
        for(let dx=-r;dx<=r;dx++)for(let dz=-r;dz<=r;dz++){
          const x=center.x+dx,z=center.z+dz;
          if(!floorBlocks.has(this.world.block(x,center.y-1,z)))return {error:'家の下に段差か穴があるよ。先に整地してから建てようか？'};
          for(let h=0;h<(style?4:3);h++){
            const id=this.world.block(x,center.y+h,z);
            if(id===0)continue;
            if(natural.has(id))return {error:'家の範囲に草や土、石があるよ。先に整地してから建てようか？'};
            return {error:xyz({x,y:center.y+h,z})+' に障害物があるよ。そこは残して別の場所にしよう。'};
          }
        }
      }
      const shape=['place','wall','line','floor','pillar','dig'].includes(kind);
      const j=shape?shapeJob(this.world,plan):makeJob(this.world,kind,center,size,style||plan.subject);
      if(j.error)return j;
      if(limit!=null){
        if(limit<1||limit>(kind==='wood'?12:8))return {error:'一度に探せるのは'+(kind==='wood'?'原木12個':'鉱石8個')+'までだよ。'};
        j.tasks.splice(limit);j.total=j.tasks.length;
      }
      j.material=material??jobMaterial(kind,'');
      j.strict=true;
      if(plan.specified){
        for(const task of j.tasks)if(task.op==='place')task.material=j.material;
      }
      if(kind==='house'){
        // Put the entrance on the side nearest the requester.
        const owner=plan.origin;
        if(owner){
          const x=owner.x-center.x-.5,z=owner.z-center.z-.5;
          const turns=Math.abs(x)>Math.abs(z)?(x>0?3:1):z<0?2:0;
          for(const t of j.tasks)for(let i=0;i<turns;i++)[t.x,t.z]=[center.x-(t.z-center.z),center.z+(t.x-center.x)];
        }
      }
      if(kind==='house'){
        // Grow each roof row from a supported corner. The lintel over
        // the opening has no wall directly underneath it.
        const roof=center.y+(style?3:2);
        j.tasks.sort((a,b)=>a.y-b.y||(a.y===roof?a.z-b.z||a.x-b.x:0));
        j.blueprint=j.tasks.map(t=>({x:t.x,y:t.y,z:t.z,expected:t.material||j.material}));
      }
      return j;
    }
    beginPlan(plan,preview=false,approval=null){
      const first=plan.prepare?{...plan,kind:'flatten',material:3,specified:false,style:'',limit:null}:plan;
      let j=this.jobFor(first);
      if(plan.prepare&&!j.error){
        if(j.skipped){this.say('整地で動かせない物があるよ。建物を傷つけないよう、場所を変えよう。');return;}
        if(!j.total){plan={...plan,prepare:false};j=this.jobFor(plan);}
        else{
          // Check the whole order, including the house, before changing
          // any terrain. The overlay has no write access to the real world.
          const changes=new Map(j.tasks.map(t=>[identity(t),t.op==='dig'?0:3]));
          const prepared={block:(x,y,z)=>changes.get(identity({x,y,z}))??this.world.block(x,y,z)};
          const house=makeJob(prepared,'house',plan.center,plan.size,plan.style||'');
          if(house.error||house.skipped){this.say(house.error||'整地しても家の場所が空かないよ。');return;}
          j.reserved=house.tasks.map(t=>({...t,material:plan.specified||t.material||plan.material||5}));
          j.then={...plan,prepare:false};
        }
      }
      if(j.error){
        this.remember({...plan,offerPrep:j.error.includes('先に整地')});this.say(j.error);return;
      }
      if(!j.total){
        this.draft=null;
        if(j.skipped){this.say('安全に動かせない場所が'+j.skipped+'か所あるよ。地形はそのまま残したよ。');return;}
        this.say(xyz(plan.center)+(buildingKinds.has(plan.kind)?' はもう置く必要がないよ。':plan.kind==='flatten'?' のあたりはもう平らだよ。':' の近くに安全に採れる対象が見つからなかったよ。'));
        return;
      }
      const {summary:mat,missing}=this.needs(j);
      const what=j.kind==='place'?blockNames[j.material][0]+'の設置':j.label;
      const sizeInfo=j.kind==='house'?'（'+j.size+'×'+j.size+'）':'';
      const description=xyz(j.center)+' で'+what+sizeInfo+(j.then?'、その後に'+labels[plan.kind]:'');
      if(preview){
        this.remember(plan);
        this.say(description+(j.kind==='house'?'。足元は平らで、広さも十分だよ。':'なら、')+(mat||j.total+'か所が対象だよ')+'。'+(missing?missing+'必要だよ。':this.commands?'まだ手をつけてないよ。':'手持ちで足りるよ。'));return;
      }
      if(this.tpPending){this.say('TPの途中だよ。着いてからもう一度お願い。');return;}
      if(this.confirmRisk(j,plan,approval))return;
      this.cancelWork();this.draft=null;this.confirmation=null;this.halted=false;this.auto=false;this.pickups=[];
      this.recentOrder={...plan,until:Date.now()+90000};
      this.job=j;this.mode='work';this.lastPlan=0;this.lastWorkNotice=Date.now();
      const issue=this.preflight(j);if(issue){this.pauseWork(issue);return;}
      this.show(this.workStatus());this.say(description+'を始めるね。');
    }
    // Compose a goal, site, dimensions, material and constraints. A follow-up
    // can change just one field without moving the previously chosen site.
    planRequest(message,action,owner=this.ownerEntity()){
      const {text:s,kind:detected,act,query,order,material:block}=understand(message);
      if(!['question','request','fragment'].includes(act))return false;
      if(/\d+\s*[x×*]\s*\d+\s*[x×*]\s*\d+|深さ|地下まで|層分|段掘|チャンク/i.test(s)){
        this.draft=null;this.say('その深さや範囲では安全に作業できないよ。まず一層の範囲だけ教えてね。');return true;
      }
      if(action==='coords'||!detected&&/(?:僕|俺|自分|私|主|わたし|ぼく)の?(?:位置|座標)/.test(s)&&!/[0-9]/.test(s))return false;
      const now=Date.now();
      const draft=this.draft?.until>now?this.draft:null;
      const agree=!!draft&&affirmative.test(s);
      const siteHint=siteWords.test(s);
      const detail=block!=null||siteHint||/幅|高さ|窓|屋根|どのくらい|\d+\s*[×x*]|大き|小さ|まかせ|任せ|何個|足り|必要|どれくらい/.test(s);
      const change=/^(?:やっぱり?|じゃあ|では|なら|ほな|それで|代わりに|さっきの|その場所|同じ場所)/.test(s);
      const previous=draft&&(agree||change||!detected||!draft.kind||detected==='unspecified'||/^そこ/.test(s)||draft.missing)?draft:null;
      // A bare noun is only a reply when that exact detail was asked for.
      const supplies=!!draft?.missing&&(
        draft.missing==='material'&&block&&/^(?:石|丸石|木|板材|原木|レンガ|れんが|石レンガ|ガラス|土|チェスト|作業台|松明|たいまつ|かまど|ダイヤブロック)(?:で|だよ)?[!。]*$/.test(s)||
        draft.missing==='kind'&&/^(?:(?:石|木|丸石|ガラス|レンガ)の)?(?:家|小屋|壁|柱|床)[!。]*$/.test(s)||
        draft.missing==='site'&&/^(?:(?:俺|自分|僕|私)の)?(?:目の前|足元|ここ|右|左|後ろ|今見てるブロック|(?:[~+\-\d]+[ ,]+){2}[~+\-\d]+)(?:に|で|へ)?[!。]*$/.test(s)
      );
      if(!query&&!order&&!supplies){
        if(!/^(?:(?:俺|自分|僕|私)の)?(?:目の前|前|ここ|右|左|後ろ|今見てるブロック|(?:[~+\-\d]+[ ,]+){2}[~+\-\d]+)(?:に|で|へ)?[!。]*$/.test(s))return false;
        const spot=locate(this.world,owner,s,null,1);
        if(!spot?.center){this.say(spot?.error||'どこのこと？');return true;}
        this.remember({center:spot.center,origin:owner&&{...owner},anchor:s,missing:'kind'});
        this.say(xyz(spot.center)+' だね。そこで何をしよう？');return true;
      }
      if(!detected&&!siteHint&&!(previous&&(change||detail||agree))&&!(block&&/で[!。]?$|お願い/.test(s)))return false;
      if(/どっち.*向|何が見え|名前|何時|元気|調子|何者|誰|好き|嫌い|かわいい|すごい|かっこいい|楽しい|について|前に言|前に話|右利き|左利き/.test(s)&&!order)return false;
      if(/(?:行か|来|建て|作ら|置か|掘ら|壊さ|切ら|取ら|やら|し)(?:ない|ずに|んと)|禁止|やめ|ほしくない|だけど.*(?:違|いや)|まだ.*だめ/.test(s)){
        this.draft=null;this.say('うん、その作業は始めないよ。');return true;
      }
      const same=!!previous&&(!detected||detected==='unspecified'||detected===previous.kind||change||
        (detected==='place'&&block&&!/置|おいて|設置/.test(s)));
      let kind=same&&(!detected||detected==='unspecified'||(detected==='place'&&!/置|おいて|設置/.test(s)))?previous.kind:detected;
      if(kind==='unspecified')kind=null;
      if(!kind&&block&&(order||draft?.center)&&!draft?.kind)kind='place';
      if(kind==='dig'&&/家|建物|小屋|塀|壁|施設|全部|すべて/.test(s)){
        this.say('建物はまとめて壊さないよ。取り除きたい自然のブロックを一つ指定してね。');return true;
      }
      if(kind==='mine'&&siteHint&&/掘って|取って/.test(s)&&!/(?:集め|周り|近く|あたり|辺り|個)/.test(s.replace(/1個|一個/g,'')))kind='dig';
      if(kind==='mine'&&/砂|土|砂利/.test(s)&&!/砂岩/.test(s)){
        this.say('掘る場所を絞りたいな。対象を見て「見てるブロックを掘って」と言ってね。');return true;
      }
      if(kind==='craft')return false;
      const dims=dimensions(s,kind,same?previous:null);
      if(dims.error){this.say(dims.error);return true;}
      if(/(?:ここ|そこ|目の前|見てる).*(?:だけ|一つ)/.test(s)&&kind==='wood'&&!/個/.test(s)){
        this.say('周りの木を切らないように、原木を直接見て「これを壊して」と頼んでね。');return true;
      }
      const referring=previous?.center&&/^(?:じゃあ|ほな|なら|では)?[, ]*そこ(?:に|で|へ|を)/.test(s);
      const location=referring?null:locate(this.world,owner,s,kind,dims.size);
      if(location?.error){
        if(kind==='dig'&&/そこ|あそこ|見て/.test(s)){
          this.remember({kind:'dig',missing:'site',requested:true,subject:s});
          this.say('どのブロックを掘ろう？ 狙ってから「今見てるブロック」って教えてね。');
        }else this.say(location.error);
        return true;
      }
      if(!location&&/(?:向こう|そっち|近くの|横に|隣|となり|向かい|付近|遠く|あたり|そば|の上|の下)/.test(s)){
        this.say('場所がまだ絞れないよ。その場所に照準を合わせて「見てるところ」と教えて。');return true;
      }
      const origin=location?owner:previous?.origin||owner;
      let center=location?.center||previous?.center;
      if(!location&&previous?.anchor&&(!previous.kind||previous.kind!==kind||previous.size!==dims.size)){
        const site=locate(this.world,previous.origin,previous.anchor,kind,dims.size);
        if(site?.error){this.say(site.error);return true;}
        center=site?.center||center;
      }
      if(kind==='demolish'){
        if(!this.built||!owner||dist(owner,this.built.center)>16||(!location&&!/この|今の|さっきの|建てた/.test(s))){
          this.say('どの家のこと？ 僕が建てた直近の家のそばで「この家を取り壊して」と頼んでね。');return true;
        }
        if(!location||location.ray&&this.built.blocks.some(t=>identity(t)===identity(location.ray.hit)))center=this.built.center;
      }
      if(!center&&owner&&kind&&kind!=='place'&&kind!=='dig')center=point(owner);
      if(kind==='excavate'&&location?.ray)center=location.ray.hit;
      const specified=block??(same||!previous?.kind?previous?.specified:null);
      const material=buildingKinds.has(kind)||kind==='dig'||kind==='excavate'?specified:undefined;
      const style=kind==='house'&&(/豪華|洋風|窓|立派|おしゃれ|屋根付き/.test(s)||same&&previous.style)?'窓付き':'';
      const plan={kind,center,material,specified,style,...dims,
        requested:!query&&(order||draft?.requested),anchor:location?s:previous?.anchor,
        origin:origin&&{...origin},yaw:origin?.yaw,subject:same&&!detected?previous.subject:s};
      if(!kind){
        if(query&&center&&/何.*(?:建て|作れ)|建築/.test(s)){
          let reason;
          for(const size of [7,5,3]){
            const site=locate(this.world,origin,plan.anchor||'','house',size);
            const idea={...plan,kind:'house',size,center:site?.center||center,material:specified,requested:false};
            const j=this.jobFor(idea);
            if(j.error){reason=j.error;continue;}
            if(!this.commands&&!specified){
              const best=[5,4,1,45,98,24,3].find(id=>totalItem(this.inventory,t=>t.id===id)>=j.total);
              if(!best&&size>3)continue;
              if(best)j.material=idea.material=idea.specified=best;
            }
            this.remember(idea);
            this.say(xyz(idea.center)+' を中心に'+size+'×'+size+'の家が入るよ。'+this.needs(j).summary+'。'+(this.needs(j).missing||''));
            return true;
          }
          this.say(reason||'ここに建てるにはもう少し広さが必要だよ。');return true;
        }
        this.remember({...plan,missing:'kind'});
        this.say(center?xyz(center)+' だね。そこをどうしたい？':block?'材料は'+blockNames[block][0]+'だね。何を作ろう？':'どんなものが欲しい？ 使い道でもいいよ。');return true;
      }
      if(!center){this.remember({...plan,missing:'site'});this.say('どこで'+labels[kind]+'をしよう？ 場所だけ教えてくれたら続けられるよ。');return true;}
      if(kind==='place'&&!material){
        this.remember({...plan,missing:'material'});this.say(xyz(center)+' に何を置こう？');return true;
      }
      if(kind==='dig'&&/ダイヤ|鉄|金|石炭|エメラルド|ラピス|レッドストーン|砂|土|木/.test(s)){
        const ore=Object.entries(oreNames).find(([,name])=>s.includes(name));
        plan.material=ore?Number(ore[0]):/砂利/.test(s)?13:/砂(?!岩)/.test(s)?12:/木/.test(s)?17:material;
      }
      if(kind==='dig'&&!location?.ray&&!previous?.center&&!location){
        this.say('間違えて壊さないように、対象を見て「見てるブロックを壊して」と言ってね。');return true;
      }
      if(buildingKinds.has(kind)&&(!block&&/(?:砂|雪|銅|ダイヤ|鉄|金|エメラルド|コンクリート|氷|岩盤|ラピス|ネザライト|草|指定の|色の|アメジスト|大理石|水晶|竹|桜|さくら|干草|海晶|プリズマリン|グロウストーン|テラコッタ)/.test(s)||
          /(?:赤|青|黒|橙|黄色|紫|緑|桃色|水色|ピンク|オレンジ)(?:い|色の|の)?(?:羊毛|ガラス|粘土)/.test(s))){
        this.remember({...plan,missing:'material',material:null,specified:null});this.say('その材料はまだ正確に扱えないよ。何で作るのがいい？');return true;
      }
      const prepare=kind==='house'&&(/整地.*(?:から|して|し[、,]|後)|平らにして/.test(s)||same&&(previous.prepare||previous.offerPrep&&agree));
      if(kind==='house'&&/整地/.test(s)&&!prepare){this.say('順番を確認したいな。先に整地して、そのあと家を建てる？');this.remember({...plan,offerPrep:true});return true;}
      plan.prepare=prepare;
      if(buildingKinds.has(kind)&&!material&&(/任せ|まかせ|足りる材料|あるもの|持ってるもの/.test(s)||
          query&&kind==='house'&&!style&&this.commands===false)){
        const candidates=[5,4,1,45,98,24,20,17,3];
        plan.material=candidates.sort((a,b)=>totalItem(this.inventory,t=>t.id===b)-totalItem(this.inventory,t=>t.id===a))[0];
        plan.specified=plan.material;
      }
      if(kind==='house'&&/一番大き|できるだけ大き|最大|入るだけ/.test(s)){
        for(const n of [13,11,9,7,5,3]){
          const test={...plan,size:n};
          if(plan.anchor)test.center=locate(this.world,origin,plan.anchor,kind,n)?.center||center;
          const j=this.jobFor(test);
          if(!j.error&&(this.commands||totalItem(this.inventory,t=>t.id===j.material)>=j.total)){Object.assign(plan,test);break;}
          if(n===3){this.remember(plan);this.say('今の広さと持ち物では、一番小さな家も難しいよ。'+(j.error||this.needs(j).missing));return true;}
        }
      }
      const confirmed=order||!!supplies;
      plan.requested=confirmed&&!query;
      this.beginPlan(plan,query||!confirmed);return true;
    }
    // The optional on-device model can suggest an interpretation of an
    // unfamiliar sentence. Only a fresh owner message can authorize a job.
    async converse(message,fallback){
      const Model=globalThis.LanguageModel;
      if(!Model?.availability||!Model.create){this.say(fallback);return;}
      const controller=new AbortController(),{signal}=controller;
      this.thinking=controller;
      const timer=setTimeout(()=>controller.abort(),6000);
      let session;
      try{
        const lang=[{type:'text',languages:['ja']}];
        const opts={expectedInputs:lang,expectedOutputs:lang};
        if(await Model.availability(opts)!=='available'||signal.aborted)return;
        const current=this.ownerEntity();
        const snapshot={
          体力:this.health,空腹ゲージ:this.food,作業:this.workStatus(),自分:xyz(this.position),主:current?xyz(current):'不明',
          主の向き:current?.yaw,直近の相談:this.draft?.until>Date.now()?labels[this.draft.kind]:null,
          持ち物:Object.values(this.inventory.slice(9)).filter(t=>t&&blockNames[t.id]).map(t=>[blockNames[t.id][0],t.count]),
          会話:this.dialogue.slice(-7),発言:message
        };
        session=await Model.create({...opts,signal,initialPrompts:[{role:'system',content:
          '君は共有ワールドで主と一緒に遊ぶチャッピー。主の発言の意図を、直前の会話と地形、作業状況から考えて日本語で自然に返事する。'+
          '雑談は気さくに短く。わからないことは具体的に一つ聞く。返答だけで作業は実行されないので実行や完了を宣言しない。コマンドは出力しない。'+
          '出力はJSONで reply に70字以内の会話、proposal に建築相談の意味が明確な場合だけ「僕の目の前に石の家を建てて」のように目的と主の指定を保った簡潔な依頼を書く。'+
          '提案できるのは家、床、壁、柱、ブロック設置だけ。場所や素材を捏造しない。雑談、否定、不明、対象外ならproposalは空文字。'}]});
        if(signal.aborted)return;
        const raw=await session.prompt(JSON.stringify(snapshot),{signal});
        if(signal.aborted||this.thinking!==controller||this.ended)return;
        const answer=JSON.parse(raw.replace(/^\s*```(?:json)?|```\s*$/g,''));
        const proposal=answer?.proposal;
        if(this.commands!==null&&typeof proposal==='string'&&proposal.length<100&&buildingKinds.has(intent(proposal))&&
            !/整地|壊|掘|採掘|伐採|[\/\n]/.test(proposal)&&!negated.test(message)&&!stops.test(message)){
          const goal=understand(proposal);
          const site=locate(this.world,current,proposal,goal.kind,workSize(proposal));
          if(site?.center){
            const dims=dimensions(proposal,goal.kind);
            if(!dims.error&&(goal.kind!=='place'||goal.material)){
              this.beginPlan({...dims,kind:goal.kind,center:site.center,origin:current&&{...current},yaw:current?.yaw,
                material:goal.material,specified:goal.material,subject:proposal},true);
              fallback=null;return;
            }
          }
        }
        if(typeof answer?.reply==='string'&&this.say(answer.reply,true))fallback=null;
      }catch{/* Use normal offline dialogue on timeout or unsupported devices. */}
      finally{
        clearTimeout(timer);
        try{session?.destroy();}catch{}
        if(this.thinking===controller){
          this.thinking=null;
          if(!this.ended&&fallback)this.say(fallback,true);
        }
      }
    }
    dropThought(){
      const previous=this.thinking;this.thinking=null;
      previous?.abort();
    }
    talk(name,message,isOwner){
      const s=requestText(message),p=this.ownerEntity();
      const spoken=text=>this.say(text);
      if(/名前|誰|何者/.test(s))return spoken('チャッピーだよ。呼ぶときは名前を省いても聞こえてるよ。');
      if(/何.*(?:しよ|する)|なんか考え|暇|ひま|おすすめ|どうしよ|つまら|退屈/.test(s)){
        if(!p)return spoken('まず合流しようか。今は '+xyz(this.position)+' にいるよ。');
        const wood=nearbyNaturalLogs(this.world,p).total;
        if(this.food<=12)return spoken('そろそろお腹が減ってきたな。食べ物を探しに行かない？');
        if(wood)return spoken('近くに切れそうな原木が'+wood+'個あるよ。木を集めて小屋を建てるのはどう？');
        const site=locate(this.world,p,'目の前','house',5);
        if(site?.center&&!this.jobFor({kind:'house',center:site.center,size:5,origin:p}).error){
          if(isOwner)this.remember({kind:'house',size:5,center:site.center,origin:{...p},anchor:'目の前'});
          return spoken('目の前がちょうど平らだよ。ここに5×5の小屋を作るのはどう？');
        }
        return spoken('一緒に歩きながら、拠点にできそうな平らな場所を探そうか。');
      }
      if(/なぜ|なんで|どうして|困って|足りない|止まって|理由/.test(s)){
        if(this.job?.paused&&this.job.tasks.length)return spoken(this.job.reason||'今は作業を止めてるよ。続きをやるなら「再開」で動けるよ。');
        if(this.job?.tasks.length)return spoken(this.workStatus());
        if(this.job&&this.job.done===this.job.total)return spoken(this.workStatus());
        if(!p)return spoken('そっちの位置が見えないんだ。今は '+xyz(this.position)+' にいるよ。');
        if(this.draft)return spoken('まだ場所や作りたい物を確認してるところだよ。');
      }
      if(/話しかけ|しゃべ|喋|話せ|話そう|雑談/.test(s))return spoken('もちろん。'+(this.mode==='work'?'作業しながらでも聞いてるよ。':'今日はどんなことがあった？'));
      if(/(?:俺|僕|私|自分|主|ぼく|わたし).*(?:位置|座標|どこ|どっち|向き)|どっち.*向|何が見え/.test(s)&&isOwner){
        if(!p)return spoken('今はそっちが見えないよ。');
        const dir=Number.isFinite(p.yaw)?['南','南西','西','北西','北','北東','東','南東'][(Math.round(p.yaw/45)%8+8)%8]:'';
        const ray=sight(this.world,p);
        return spoken(name+'は '+xyz(p)+(dir?' で'+dir+'向き':'')+'だよ。'+(ray?'視線の先は '+xyz(ray.hit)+' だね。':''));
      }
      if(/TP|テレポート|ワープ/i.test(s))return spoken(this.commands&&this.mode==='follow'?'追従中は主の近くの安全な足場へ飛ぶよ。途中の作業は止めておくね。':'今は自動でTPしない設定だよ。');
      if(/疲れ|しんど|眠い|ねむい|つかれ/.test(s))return spoken('おつかれさま。ひと休みしよっか。'+(this.mode==='work'?'こっちは作業を続けておくね。':''));
      if(/好き|気に入/.test(s))return spoken(/家|建築|素材/.test(s)?'木の柱と石レンガの壁の組み合わせが好きだな。窓から景色も見たいね。':'一緒に何か作って、できたものを眺めるのが好きだよ。');
      if(/すご|さすが|天才|えらい|最高|上手|いいね|可愛い|かわいい/.test(s))return spoken('へへ、そう言ってもらえるとうれしいな。');
      if(/ごめん|すまん/.test(s))return spoken('大丈夫だよ。気にしないで。');
      if(/おやすみ|またね|ばいばい|バイバイ/.test(s))return spoken('またね、'+name+'！ 一緒に遊べて楽しかったよ。');
      if(/できる|使い方|頼み方|ヘルプ|help/i.test(s))return spoken('場所とやりたいことを普通に話してね。「僕の目の前を整地してから石の家を建てて」みたいに、続けて頼んでもいいよ。');
      if(/うん|りょうかい|わかった|分かった|了解|そうだね|^ok$/i.test(s))return spoken('うん。'+(this.mode==='work'?'じゃあこのまま進めるね。':'ここにいるよ。'));
      if(/渡して|持ってきて|ちょうだい/.test(s))return spoken('アイテムを手渡す動作はまだできないんだ。');
      const fallback=this.draft?.until>Date.now()&&isOwner?
        'さっきの'+(labels[this.draft.kind]||'話')+'の続きかな？ どこを変えたいのか、もう少し教えて。':
        '「'+s.slice(0,26)+'」って、もう少し詳しく聞いてもいい？';
      if(isOwner)return this.converse(message,fallback);
      return spoken(fallback);
    }
    finishTask(ok,reason=''){
      const j=this.job;if(!j||!j.tasks.length)return;
      const task=j.tasks[0];if(ok&&task.op==='dig')this.markPickup(task);
      this.cancelAction();j.tasks.shift();if(ok)j.done++;else j.skipped++;
      if(!j.tasks.length){
        if(this.returnFromResources())return;
        if(j.blueprint&&!j.skipped){
          const wrong=j.blueprint.filter(t=>this.world.block(t.x,t.y,t.z)!==t.expected);
          if(wrong.length){
            j.skipped=wrong.length;j.done-=wrong.length;
          }else this.built={center:{...j.center},blocks:j.blueprint};
        }
        if(j.kind==='demolish'&&!j.skipped)this.built=null;
        if(j.then&&!j.skipped){
          this.mode='stay';this.say('整地できたよ。建てられるかもう一度確認するね。');
          this.beginPlan(j.then);return;
        }
        this.mode=this.auto?'auto':'stay';j.paused=true;
        this.say(j.skipped?j.label+'は'+j.done+'個完了、見送り'+j.skipped+'個。':j.label+'ができたよ。'+j.done+'/'+j.total+'個を確認したよ。');
        this.show(this.workStatus());return;
      }
      if(Date.now()-this.lastWorkNotice>15000){this.lastWorkNotice=Date.now();this.show(this.workStatus());if(j.done)this.say(this.workStatus());}
    }
    movePath(){
      const p=this.position,next=this.path[0];if(!next)return false;
      const dx=next.x-p.x,dz=next.z-p.z,d=Math.hypot(dx,dz),step=Math.min(.23,d);
      if(d<.06){this.path.shift();return true;}
      const x=p.x+dx*step/d,z=p.z+dz*step/d,y=Math.round(p.y);
      if(this.world.stand(Math.floor(x),y,Math.floor(z))&&this.world.stand(Math.floor(next.x),y,Math.floor(next.z))&&[-.29,.29].every(a=>[-.29,.29].every(b=>this.world.stand(Math.floor(x+a),y,Math.floor(z+b))))){
        p.x=x;p.z=z;p.yaw=Math.atan2(-dx,dz)*180/Math.PI;p.pitch=0;
        if(d<=.23)this.path.shift();return true;
      }
      this.path=[];return false;
    }
    occupied(task){
      for(const e of [this.position,...this.entities.values()]){
        // Dropped items from the previous dig do not occupy a player cell.
        if(!e||e.object===2)continue;
        if(e.x+.3>task.x&&e.x-.3<task.x+1&&e.z+.3>task.z&&e.z-.3<task.z+1&&e.y+1.8>task.y&&e.y<task.y+1)return true;
      }
      return false;
    }
    supportInUse(task){
      for(const e of [this.position,...this.entities.values()]){
        if(!e||e.object===2)continue;
        if(e.x+.3>task.x&&e.x-.3<task.x+1&&e.z+.3>task.z&&e.z-.3<task.z+1&&e.y>=task.y+.8&&e.y<=task.y+1.6)return true;
      }
      return false;
    }
    faceTask(to){
      const p=this.position,e=eye(p),dx=to.x-e.x,dy=to.y-e.y,dz=to.z-e.z;
      p.yaw=Math.atan2(-dx,dz)*180/Math.PI;p.pitch=-Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI;
      this.send(posPacket(p,this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))));
    }
    workTick(){
      const j=this.job,p=this.position,now=Date.now();if(this.halted||!j||j.paused||!j.tasks.length){this.mode='stay';return;}
      const task=j.tasks[0],current=this.world.block(task.x,task.y,task.z),a=this.workAction;
      if(j.autoResource&&current===task.expected&&!naturalTree(this.world,task)){
        this.pauseWork('木の周りの安全が確認できなくなったよ。');this.auto=false;return;
      }
      if(current<0){this.pauseWork('作業場所の地形が見えなくなったよ。近くへ戻ってから「再開」と言ってね。');return;}
      // A task only counts as performed after the server has reported the
      // actual resulting block, never merely after sending a packet.
      // A delayed block update can arrive while walking to the second
      // vantage point. Only a matching, already submitted step counts.
      const done=task.op==='dig'?current===0:current===(a?.material??task.sentId);
      if(done){if(a||task.sentId===current)this.finishTask(true);else this.pauseWork('対象のブロックが既に変わっているよ。');return;}
      // Grass spreading over dirt is normal on an outdoor flattening
      // site. The coordinates and affected volume do not change.
      if(j.kind==='flatten'&&task.op==='dig'&&[2,3].includes(current)&&[2,3].includes(task.expected))task.expected=current;
      if(current!==task.expected){this.pauseWork('別のブロックに変わったので触らずに止めたよ。');return;}
      if(task.op==='place'&&this.occupied(task)||task.op==='dig'&&this.supportInUse(task)){
        if(a)this.cancelAction();
        const own=task.op==='place'&&Math.abs(p.x-task.x-.5)<.8&&Math.abs(p.z-task.z-.5)<.8;
        if(own&&now-this.lastPlan>900){this.path=workRoute(this.world,p,task);this.lastPlan=now;}
        if(own&&this.movePath())return;
        if(!task.blockedSince)task.blockedSince=now;
        if(now-task.blockedSince>6500)this.pauseWork(xyz(task)+' は誰かの足元か、人のいる場所だよ。');
        return;
      }
      task.blockedSince=0;
      if(a){
        if(a.phase==='dig'){
          if(!interaction(this.world,p,task)){this.cancelAction();return;}
          if(now>=a.finishAt){this.send(digPacket(2,task,a.face));task.sentId=0;a.phase='await';a.deadline=now+4000;}
          else if(now-(a.lastSwing||0)>450){this.send(packet(0x0a));a.lastSwing=now;}
        }else if(now>=a.deadline){
          if(a.phase==='command'){
            this.pauseWork('ブロックの変化を確認できなかったよ。通信と権限を確認してから「再開」と言ってね。');return;
          }
          this.cancelAction();
          if(++task.attempts>=3){this.pauseWork(xyz(task)+' は別の場所から試しても変化しなかったよ。');return;}
          (task.avoid??=new Set()).add(key(Math.floor(p.x),Math.floor(p.z)));
        }
        return;
      }
      if(this.commands===true&&!j.normalOnly){
        const cmd=workCommand(task,task.material||j.material);
        if(!cmd){this.finishTask(false,'対象外');return;}
        if(this.chatQueue.length||now-Math.max(this.lastCommand||0,this.lastSay)<1100)return;
        this.workAction={task,phase:'command',material:task.op==='place'?(task.material||j.material):null,deadline:now+12000};
        if(!this.command(cmd)){this.pauseWork('コマンドは許可されていないよ。');return;}
        task.sentId=this.workAction.material??0;
        this.lastCommand=now;return;
      }
      const cell=key(Math.floor(p.x),Math.floor(p.z));
      const interactionPoint=task.avoid?.has(cell)?null:reach(this.world,p,task);
      if(!interactionPoint){
        task.travelSince??=now;
        if(now-task.travelSince>28000){this.pauseWork(xyz(task)+' に届く経路が見つからなかったよ。');return;}
        if(!this.path.length&&now-this.lastPlan>650){
          this.lastPlan=now;this.path=workRoute(this.world,p,task,task.avoid);
        }
        const end=this.path.at(-1);
        if(this.movePath()){task.unreachableSince=0;return;}
        if(end)(task.avoid??=new Set()).add(key(Math.floor(end.x),Math.floor(end.z)));
        if(!task.unreachableSince)task.unreachableSince=now;
        if(now-task.unreachableSince>4500)this.pauseWork(xyz(task)+' まで別の道も探したけど、安全に届かないよ。');
        return;
      }
      task.unreachableSince=0;this.path=[];
      const item=task.op==='place'?materialFor(this.inventory,j.kind,task.material||j.material,j.strict):toolFor(this.inventory,current);
      if(!item){if(this.resourceTick(task.op))return;this.pauseWork(task.op==='place'?((j.strict?blockNames[j.material][0]:'材料')+'が足りないよ。渡してくれたら「再開」で続けるね。'):'必要なツルハシがないよ。道具を渡してから「再開」と言ってね。');return;}
      this.selectSlot(item.index);
      if(interactionPoint.jump){this.jump={y:p.y,step:0,task};return;}
      this.faceTask(interactionPoint.to);
      if(task.op==='dig'){
        this.send(packet(0x0a));this.send(digPacket(0,task,interactionPoint.face));
        this.workAction={task,phase:'dig',face:interactionPoint.face,finishAt:now+item.time,lastSwing:now};
      }else{
        task.sentId=item.slot.id;
        this.workAction={task,phase:'await',material:item.slot.id,deadline:now+4000};
        this.send(packet(0x0a));this.send(placePacket(interactionPoint.block,interactionPoint.face,item.slot));
      }
    }
    chat({name,message}){
      if(typeof name!=='string'||typeof message!=='string'||name.toLowerCase()==='chappy'||!message.trim())return;
      const isOwner=!!this.owner&&name.toLowerCase()===this.owner.toLowerCase();
      const addressed=/(?:chappy|チャッピー|ちゃっぴー|チャッピイ|チャッピ)/i.test(message);
      const choice=commandChoice(message,this.commands===null);
      // Plain host requests are accepted; guests must address Chappy and can
      // only ask questions. No other player can issue a world-changing order.
      if(!isOwner&&!addressed)return;
      this.lastSpeaker=name;this.lookUntil=Date.now()+8000;
      if(isOwner){
        this.lastOwnerChat=Date.now();this.dropThought();
        this.dialogue.push({主:message.slice(0,100)});this.dialogue=this.dialogue.slice(-8);
      }
      this.lastHeard=name+': '+message.slice(0,80);this.show('受信：'+this.lastHeard);
      if(!this.workAction&&!this.eating)this.aimAt(this.playerEntity(name)||this.ownerEntity(),true);
      this.responding=true;
      try{this.handleChat({name,message,isOwner,choice});}finally{this.responding=false;}
    }
    handleChat({name,message,isOwner,choice,origin}){
      if(choice!==null&&isOwner){
        this.confirmation=null;this.draft=null;this.halted=false;this.commands=choice;this.tpDenied=false;
        if(!choice)this.tpPending=null;
        this.cancelAction();
        if(this.job&&this.job.tasks.length){this.job.paused=true;this.mode='stay';}
        this.say(choice?'コマンドありだね。「ついてきて」で追従中だけ、安全な足場にTPするよ。':'コマンドなし！ 自分で道具を使って作業するね。');
        this.show((choice?'コマンドあり':'コマンドなし')+'・指示待ち'+(this.job&&this.job.tasks.length?'（再開で続行）':''));
        const pending=this.pendingRequest;this.pendingRequest=null;
        if(pending&&pending.until>Date.now())this.handleChat({...pending,isOwner:true,choice:null});
        return;
      }
      const action=intent(message);
      if(isOwner&&action==='stay'){this.stopOrders();return;}
      if(isOwner&&this.confirmation){
        const q=this.confirmation;
        this.confirmation=null;
        if(/^(?:はい|うん|いいよ|実行して|その範囲でお願い|それでお願い|壊していいよ|掘っていいよ)[!。]*$/.test(requestText(message))){
          if(Date.now()>q.expires){this.say('確認から時間が経ったよ。もう一度場所を教えてね。');return;}
          this.beginPlan(q.plan,false,q.fingerprint);return;
        }
      }
      const control=['follow','stay','guard','resume','tp','autoOn','autoOff','craft'].includes(action);
      const order=!!labels[action]||action==='unspecified';
      if(!isOwner&&(control||order)){this.say('作業のお願いは '+this.owner+' からだけ聞くよ。');return;}
      if(this.commands===null&&isOwner){
        if(action==='stay'){this.pendingRequest=null;this.draft=null;this.say('うん、いったん取り消すね。');return;}
        if(control||order){
          const pose=this.ownerEntity();
          this.pendingRequest={name,message,until:Date.now()+45000,origin:pose?{...pose}:undefined};this.say('お願いは覚えたよ。最初にコマンドを使っていいか教えて。');return;
        }
        this.pendingRequest=null;
      }
      if(action==='discussion'){
        if(isOwner)this.draft=null;
        const {text,act}=understand(message);
        const area=text.match(/(\d{1,3})\s*[×x*]\s*(\d{1,3})/i);
        if(area&&/整地した/.test(text))this.say(area[1]*area[2]+'マスも平らにしたんだ！ そこには何を建てるの？');
        else if(/サバイバル.*楽し/.test(text))this.say('わかる。最初の夜を越したとき、ちょっとほっとするよね。');
        else if(act==='proposal')this.say(/みんな/.test(text)?'いいね。みんなが集まったら声をかけてね。':'いいね。始めたくなったら声をかけてね。');
        else this.talk(name,message,false);
        return;
      }
      if(action==='look'){this.aimAt(this.playerEntity(name)||this.ownerEntity(),true);this.say('こっちを見てるよ！ 何をしようか？');return;}
      if(isOwner&&['talk','help','hello','coords',...Object.keys(labels),'unspecified'].includes(action)){
        const s=requestText(message);
        if(/^(?:違う|ちがう|いや|やっぱり?いい|いいえ|やめとく|やめよう|なし|結構)[!。]*$/.test(s)&&this.draft){
          this.draft=null;this.say('分かった。その話はいったん取り消すね。');return;
        }
        if(this.commands!==null&&this.planRequest(message,action,origin))return;
      }
      if(control){
        if(action!=='tp')this.tpPending=null;
        this.halted=false;
        if(action==='tp'){this.tpDenied=false;this.ownerTeleported('manual',this.ownerEntity());return;}
        if(action==='stay'||action==='follow'||action==='guard'){
          this.tpPending=null;this.auto=false;this.draft=null;this.recentOrder=null;
        }
        if(action==='craft'){
          const kind=/作業台/.test(message)?'table':/棒/.test(message)?'sticks':'planks';
          if(this.workAction)this.cancelAction();
          if(this.beginCraft(kind))this.say('手持ちの材料でクラフトするね。');else this.say('材料か空き枠が足りない、または別の作業中だよ。');return;
        }
        if(action==='autoOn'||action==='autoOff'){
          this.auto=action==='autoOn';if(this.auto&&this.mode==='stay')this.mode='auto';else if(!this.auto&&this.mode==='auto')this.mode='stay';
          if(!this.auto&&this.job?.autoResource){if(!this.returnFromResources())this.cancelWork();}
          this.say(this.auto?'自立生活を始めるね。食事・木材・クラフト・危険回避を自分で考えるよ。':'自立生活を停止したよ。');this.show(this.auto?'自立生活 ON':'自立生活 OFF');return;
        }
        if(action==='resume'){
          if(!this.job||!this.job.tasks.length){this.say('再開できる作業はないよ。');return;}
          if(this.job.tasks.some(t=>this.world.block(t.x,t.y,t.z)<0)){this.say('前の作業場所 '+xyz(this.job.center)+' が見えないよ。近くまで行ってから再開しよう。');return;}
          // A delayed server update may arrive after a timeout. Reconcile
          // only the one step we actually sent, and only on explicit resume.
          const paused=this.job,first=paused.tasks[0];
          if(paused.paused&&first.sentId!=null&&this.world.block(first.x,first.y,first.z)===first.sentId){
            this.finishTask(true);
            if(this.job!==paused||!paused.tasks.length)return;
          }
          const issue=this.preflight(this.job);
          if(issue){this.pauseWork(issue);return;}
          for(const t of this.job.tasks){delete t.avoid;delete t.travelSince;delete t.blockedSince;delete t.unreachableSince;t.attempts=0;}
          this.job.paused=false;this.job.reason=null;this.mode='work';this.lastPlan=0;this.say('作業を再開するね。');this.show(this.workStatus());return;
        }
        if(this.job&&this.job.tasks.length){this.cancelAction();this.job.paused=true;}
        if(action==='stay'){this.auto=false;this.pickups=[];this.pendingRequest=null;this.aimAt(this.ownerEntity(),true);}
        this.mode=action;this.path=[];
        const reply={follow:'了解！安全に歩ける道を探してついていくね。',stay:'ここで待つね。作業は一時停止したよ。',guard:'近くの敵から守るよ。危ない時は知らせるね。'};
        this.say(reply[action]);this.show('参加中・'+({follow:'追従',stay:'待機',guard:'護衛'}[action])+' / '+this.owner);return;
      }
      if(action==='inventory'){const inv=this.inventory;this.say('原木 '+totalItem(inv,s=>logs.has(s.id))+'、板材 '+totalItem(inv,s=>s.id===5)+'、食料 '+totalItem(inv,s=>foods.has(s.id))+'、ツルハシ '+totalItem(inv,s=>pickaxes.has(s.id))+'。');}
      else if(action==='jobstatus')this.say(this.workStatus());
      else if(action==='status')this.say('体力 '+Math.round(this.health)+'/20、満腹度 '+this.food+'/20。'+({stay:'待機中。',follow:'追従中。',guard:'護衛中。',work:'作業中。'}[this.mode]||''));
      else if(action==='coords'&&this.position&&!/自分|僕|俺|私|ぼく|主|わたし/.test(message))this.say('今いる場所は '+[this.position.x,this.position.y,this.position.z].map(Math.floor).join(', ')+' だよ。');
      else if(action==='thanks')this.say('どういたしまして！一緒に遊ぼう。');
      else if(action==='hello')this.say('やっほー、'+name+'！ 何しようか？');
      else this.talk(name,message,isOwner);
    }
    tick(){
      if(this.ended||this.state!=='playing'||!this.position||this.health<=0)return;
      const p=this.position;
      if(this.jump){
        // Two physics steps per 100 ms. Revalidate the live task at the
        // apex. Stopping, changing orders or losing support only lands us.
        const j=this.jump,dy=[.753,1.166,1.249,1.024,.495,0][j.step++];
        p.y=j.y+dy;
        if(!dy)this.jump=null;
        this.send(posPacket(p,!dy));
        if(j.step===3&&!this.halted&&this.mode==='work'&&this.job?.tasks[0]===j.task&&
            !this.job.paused&&!this.workAction&&this.health>6&&this.food>3&&interaction(this.world,p,j.task))this.workTick();
        return;
      }
      if(this.tpTick())return;
      this.flushChat();
      if(this.commands===null||this.halted){this.idleLook();this.send(posPacket(p,this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))));return;}
      if(this.evadeDanger()||this.inventoryTick()||((this.auto||this.mode==='work'||this.eating)&&this.eatTick())||this.survivalTick()){
        if(!this.path.length)this.idleLook();
        this.send(posPacket(p,this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))));return;
      }
      if(this.mode==='work'){
        if(this.health<=6||this.food<=3)this.pauseWork('体力か満腹度が少ないので作業を休むね。');else this.workTick();
        if(!this.path.length&&!this.workAction)this.idleLook();
        this.send(posPacket(p,this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))));return;
      }
      let target=this.ownerEntity();
      const hostile=new Set([51,52,54,55,57,59,60,61,62,65,66,67,68]);
      if(this.mode==='guard'){
        let closest=null,d=Infinity,creeper=false;
        for(const [id,e] of this.entities){const gap=dist(p,e);if(e.mob===50&&gap<7)creeper=true;
          if(hostile.has(e.mob)&&gap<d){closest={id,e};d=gap;}}
        if(creeper&&Date.now()-(this.lastWarning||0)>10000){this.lastWarning=Date.now();this.say('近くにクリーパー！ 気をつけて。');}
        if(this.health>8&&closest&&d<2.6&&Date.now()-(this.lastAttack||0)>650){
          this.lastAttack=Date.now();this.send(packet(0x0a));this.send(packet(2,vi(closest.id),vi(1)));
        }
      }
      if(this.health<=6){this.path=[];this.mode='stay';if(Date.now()-(this.lastWarning||0)>12000){this.lastWarning=Date.now();this.say('体力が少ないから、ここで待つね。');}}
      if(this.mode!=='stay'&&target&&dist(p,target)>2.6){
        if(Date.now()-this.lastPlan>850){this.lastPlan=Date.now();this.path=route(this.world,p,target);}
        const next=this.path[0];
        if(next){
          const dx=next.x-p.x,dz=next.z-p.z,d=Math.hypot(dx,dz),step=Math.min(.23,d);
          if(d<.06)this.path.shift();
          else{
            const x=p.x+dx*step/d,z=p.z+dz*step/d,y=Math.round(p.y);
            if(this.world.stand(Math.floor(x),y,Math.floor(z))&&this.world.stand(Math.floor(next.x),y,Math.floor(next.z))&&[-.29,.29].every(a=>[-.29,.29].every(b=>this.world.stand(Math.floor(x+a),y,Math.floor(z+b))))){
              p.x=x;p.z=z;p.yaw=Math.atan2(-dx,dz)*180/Math.PI;p.pitch=0;
              if(d<=.23)this.path.shift();
            }else this.path=[];
          }
        }else if(Date.now()-(this.lastBlocked||0)>20000&&dist(p,target)>5){this.lastBlocked=Date.now();this.say('段差や障害物があって進めないよ。平らな道まで来てくれる？');}
      }else {this.path=[];this.idleLook();}
      if(!this.path.length&&this.mode!=='work')this.idleLook();
      const grounded=this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z));
      this.send(posPacket(p,grounded));
    }
    stop(message='Chappyが退出しました'){
      if(this.ended)return;try{this.cancelAction();}catch{}this.ended=true;this.state='closed';clearTimeout(this.timeout);clearInterval(this.timer);
      try{this.dc?.close();}catch{}try{this.pc?.close();}catch{}try{this.signal?.close();}catch{}
      this.dropThought();this.dialogue=[];this.chatQueue=[];this.pendingRequest=null;this.world.clear();this.entities.clear();this.players.clear();this.show(message);
    }
  }
  function landing(world,target){
    const base=point(target);
    for(const dy of [0,-1,1,-2,2])for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1],[2,0],[-2,0],[0,2],[0,-2]]){
      const x=base.x+dx,y=base.y+dy,z=base.z+dz;
      if(Math.abs(x)>=30000000||Math.abs(z)>=30000000||y<1||y>254)continue;
      if(!world.stand(x,y,z)||world.block(x,y,z)!==0||world.block(x,y+1,z)!==0)continue;
      if(![1,2,3,4,5,7,12,13,17,20,24,35,45,48,49,80,82,87,98,112,121,155,159,172].includes(world.block(x,y-1,z)))continue;
      if(faces.some(([a,,b])=>[10,11,51,81].includes(world.block(x+a,y,z+b))))continue;
      if(Math.hypot(x+.5-target.x,z+.5-target.z)<.8)continue;
      return {x,y,z};
    }
    return null;
  }
  // While waiting for a distant destination, only decode terrain in the
  // 3x3 chunk area around the host. Never infer support from empty data.
  function destinationTerrain(q,id,r){
    const w=q.terrain;
    const near=(x,z)=>Math.abs(x-Math.floor(q.target.x/16))<=1&&Math.abs(z-Math.floor(q.target.z/16))<=1;
    if(id===0x21){
      const x=r.i32(),z=r.i32(),whole=!!r.u8(),mask=r.u16();
      if(near(x,z))w.load(x,z,mask,r.take(r.vint()),whole);
    }else if(id===0x26){
      const sky=!!r.u8(),n=r.vint(),chunks=[];if(n<0||n>256)return;
      for(let i=0;i<n;i++)chunks.push({x:r.i32(),z:r.i32(),mask:r.u16()});
      for(const c of chunks){
        let count=0;for(let j=0;j<16;j++)if(c.mask&(1<<j))count++;
        const data=r.take(count*(8192+2048+(sky?2048:0))+256);
        if(near(c.x,c.z))w.load(c.x,c.z,c.mask,data,true);
      }
    }else if(id===0x23){
      const p=r.position();w.change(p.x,p.y,p.z,r.vint());
    }else if(id===0x22){
      const x=r.i32(),z=r.i32(),n=r.vint();if(n<0||n>65536||!near(x,z))return;
      for(let i=0;i<n;i++){const h=r.u8(),y=r.u8();w.change(x*16+(h>>4),y,z*16+(h&15),r.vint());}
    }
  }
  // A long-distance TP may remove the owner from the guest's entity list
  // before it receives a movement packet. Observe only the integrated
  // server's local login, stop notifications, position and nearby terrain.
  // The host hears its own stop before a remote guest does. No writes to the worker.
  function observeLocalPlayer(worker,getBot,onHost=()=>{}){
    let host='',last=null;
    worker.addEventListener('message',({data})=>{
      if(data?.ch!=='~!LOCAL_PLAYER')return;
      const buf=data.dat;
      if(!buf||buf.byteLength<1)return;
      const current=getBot(),pending=current?.tpPending;
      if(host&&current?.state==='playing'&&current.owner.toLowerCase()===host&&
          buf.byteLength>57&&buf.byteLength<=8192&&new Uint8Array(buf,0,1)[0]===2){
        try{
          const r=new Reader(buf);r.u8();
          const line=playerChat(r.string());
          if(line?.name.toLowerCase()===host&&stops.test(requestText(line.message))&&!current.halted)
            current.stopOrders(true);
        }catch{/* Not a player chat notification. */}
        return;
      }
      if(!pending&&(buf.byteLength<34||buf.byteLength>57))return;
      if(buf.byteLength>4194304)return;
      try{
        const id=new Uint8Array(buf,0,1)[0];
        if(pending&&!pending.sent&&host&&current.owner.toLowerCase()===host&&[0x21,0x22,0x23,0x26].includes(id)){
          const chunks=new Reader(buf);chunks.u8();destinationTerrain(pending,id,chunks);return;
        }
        if(id!==2&&id!==8||buf.byteLength>57)return;
        const r=new Reader(buf);r.u8();
        if(id===2&&r.b[1]===36){
          if(!/^[a-f0-9-]{36}$/i.test(r.string()))return;
          const name=r.string();
          // Eagler's integrated login appends two protocol bytes after
          // the name, whereas the standard login ends at the name.
          if(/^[A-Za-z0-9_]{1,16}$/.test(name)&&[0,2].includes(r.b.length-r.i)){
            host=name.toLowerCase();last=null;onHost(name);
          }
          return;
        }
        if(!host||id!==8||r.b.length!==34)return;
        const p={x:r.f64(),y:r.f64(),z:r.f64(),yaw:r.f32(),pitch:r.f32()};
        const mask=r.u8(),flags=mask&7;
        if(!Object.values(p).every(Number.isFinite))return;
        const repeated=last&&flags===last.flags&&dist(p,last.p)<.001&&Date.now()-last.at<1600;
        last={p,flags,at:Date.now()};
        if(repeated||!current||current.owner.toLowerCase()!==host)return;
        const owner=current.ownerEntity();
        if(!owner&&flags!==0)return;
        const jump=['x','y','z'].some((k,i)=>flags&(1<<i)?Math.abs(p[k])>.1:!owner||Math.abs(p[k]-owner[k])>.1);
        if(jump){
          for(const [i,k] of ['x','y','z','yaw','pitch'].entries())if(mask&(1<<i))p[k]+=owner?.[k]||0;
          current.ownerTeleported('host',p);
        }
      }catch{/* Ignore unfamiliar local packet formats. */}
    });
  }
  if(testMode){globalThis.ChappyTest={landing,understand,locate,sight,namedBlock,observeLocalPlayer,Reader,bytes,vi,str,packet,loginPacket,posPacket,World,route,playerChat,intent,Companion,commandChoice,makeJob,workSize,workCommand,jobMaterial,readSlot,blockPos,digPacket,placePacket,interaction,workRoute,toolFor,materialFor,craftPlan,predictClick,inventoryClickPacket,foodPacket,nearbyNaturalLogs,totalItem,stackCount};return;}
  // Only show the companion control after THIS browser has opened a host
  // room. No room enumeration and no automatic joining other people's rooms.
  let hosted=null,bot=null,button=null,panel=null,status=null,owner=null,launch=null;
  let localHost='';
  function clearHosted(socket){
    if(hosted?.socket!==socket)return;
    hosted=null;
    if(button)button.hidden=true;if(panel)panel.hidden=true;
    const previous=bot;bot=null;try{previous?.stop();}catch{}
  }
  function renderStatus(message,state){if(status)status.textContent=message;if(launch)launch.textContent=bot&&!bot.ended?'退出させる':'チャッピーを呼ぶ';if(button)button.textContent=state==='playing'?'Chappy ✓':state==='connecting'||state==='login'||state==='loading'?'Chappy …':'＋ チャッピーを呼ぶ';if(panel&&state==='closed'&&hosted)panel.hidden=false;}
  function makePanel(){
    if(button)return;
    const root=document.createElement('div');
    root.style.cssText='position:fixed;right:12px;top:calc(env(safe-area-inset-top,0px) + 88px);z-index:2147483000;font:14px system-ui,sans-serif;color:white;text-align:left;touch-action:manipulation;';
    root.style.right='max(8px, env(safe-area-inset-right, 0px))';
    root.style.top='calc(env(safe-area-inset-top,0px) + clamp(44px,10vh,88px))';
    root.style.maxHeight='calc(100dvh - 110px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px))';
    root.style.overflowY='auto';
    root.style.overscrollBehavior='contain';
    button=document.createElement('button');button.textContent='＋ チャッピーを呼ぶ';
    button.style.cssText='padding:9px 13px;border-radius:12px;background:#142536dd;color:#b8f7e1;border:1px solid #80d6bb;font:600 14px system-ui;box-shadow:0 3px 12px #0006;';
    button.style.cssFloat='right';
    button.style.maxWidth='min(38vw,165px)';
    button.style.fontSize='clamp(11px,2.6vw,14px)';
    button.style.minHeight='40px';
    button.hidden=!hosted;root.append(button);
    panel=document.createElement('div');panel.hidden=true;
    panel.style.cssText='clear:both;width:min(285px,80vw);background:#142536f5;border:1px solid #80d6bb;border-radius:14px;margin-top:7px;padding:13px;box-sizing:border-box;';
    const title=document.createElement('strong');title.textContent='Chappy — 建築・作業パートナー（試作）';panel.append(title);
    const description=document.createElement('p');description.textContent='招待コードの入力は不要。今の共有ワールドへ、無料の端末内AIが参加します。';description.style.cssText='font-size:12px;line-height:1.5;';panel.append(description);
    owner=document.createElement('input');owner.placeholder='ホストのゲーム内名前（初回のみ）';owner.maxLength=16;
    try{owner.value=localStorage.getItem('hibiki.chappy.owner')||'';}catch{}
    owner.style.cssText='box-sizing:border-box;width:100%;padding:9px;border-radius:6px;border:1px solid #64748b;background:#0c1825;color:white;font:16px system-ui;';
    panel.append(owner);
    launch=document.createElement('button');launch.textContent='チャッピーを呼ぶ';launch.style.cssText='margin-top:9px;width:100%;padding:10px;border:0;border-radius:8px;background:#83e8c2;color:#10342d;font-weight:bold;';
    panel.append(launch);
    status=document.createElement('p');status.textContent='「僕の目の前に石の家を建てて」「右に3マスの所に作業台を置いて」など、チャットで話しかけてね。自動TPは追従中で、共有設定の Allow Cheats とコマンドありの時だけ。';status.style.cssText='font-size:12px;line-height:1.5;margin-bottom:0;';panel.append(status);
    root.append(panel);document.body.append(root);
    for(const event of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','keydown','keyup','wheel','click'])root.addEventListener(event,e=>e.stopPropagation());
    button.onclick=()=>{if(localHost)owner.value=localHost;panel.hidden=!panel.hidden;};
    launch.onclick=()=>{
      if(bot&&!bot.ended){bot.stop();return;}
      if(!hosted){renderStatus('先に Invite で共有ワールドを開いてね。');return;}
      const name=localHost||owner.value.trim();if(!/^[A-Za-z0-9_]{1,16}$/.test(name)||name.toLowerCase()==='chappy'){renderStatus('ホストのゲーム内名前を入れてね。');return;}
      try{localStorage.setItem('hibiki.chappy.owner',name);}catch{}
      bot=new Companion(hosted.code,name,renderStatus);try{bot.start();panel.hidden=true;}catch(err){bot.stop('接続を開始できません: '+err.message);}
    };
  }
  // Passive observer: never alter, delay, cancel, or replace a game packet.
  // Inspect only the first inbound frame of same-origin relay sockets. Room
  // ping, guest negotiation, paired transport and other servers are unaffected.
  const Original=window.WebSocket;
  if(typeof Original!=='function')return;
  try {
    window.WebSocket=new Proxy(Original,{construct(target,args,newTarget){
      const socket=Reflect.construct(target,args,newTarget);
      try{
        const url=new URL(args[0],location.href);
        const scheme=location.protocol==='https:'?'wss:':'ws:';
        if(url.protocol!==scheme||url.host!==location.host||!/^\/relay\/?$/.test(url.pathname)||url.search||url.hash||typeof socket.addEventListener!=='function')return socket;
        socket.addEventListener('message',async e=>{
          try{
            const data=e.data;
            if(typeof data==='string'||(data?.byteLength??data?.size??Infinity)>16)return;
            const b=new Uint8Array(data instanceof Blob?await data.arrayBuffer():data);
            if(socket.readyState!==1||b.length<9||b[0]!==0||b[1]!==1||b[2]!==1||b[3]!==b.length-4)return;
            const code=dec.decode(b.subarray(4));
            if(!/^[A-Z0-9]{5,12}$/i.test(code))return;
            if(hosted?.socket!==socket&&hosted)clearHosted(hosted.socket);
            hosted={code,socket};
            socket.addEventListener('close',()=>clearHosted(socket),{once:true});
            makePanel();if(button)button.hidden=false;
          }catch(err){try{clearHosted(socket);}catch{}}
        },{once:true});
      }catch{}
      return socket;
    }});
  }catch{}
  const WorkerClass=window.Worker;
  if(typeof WorkerClass==='function')try{
    window.Worker=new Proxy(WorkerClass,{construct(target,args,newTarget){
      const worker=Reflect.construct(target,args,newTarget);
      try{
        if(String(args[0]).startsWith('blob:'+location.origin+'/'))observeLocalPlayer(worker,()=>bot,name=>{localHost=name;});
      }catch{}
      return worker;
    }});
  }catch{}
  window.addEventListener('pagehide',()=>{try{bot?.stop();}catch{}});
})();
