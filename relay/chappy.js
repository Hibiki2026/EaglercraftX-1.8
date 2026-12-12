/* Chappy companion - an opt-in, local, headless guest for Hibiki shared worlds.
 * No AI service, credentials, server process, chat upload, or admin commands.
 * This prototype speaks the 1.8 LAN packet format; do not enable on production
 * until a real host/guest session has been verified with the current client.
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
      else if(kind==='mine'&&/石を|丸石/.test(message))allowed=new Set([1,4]);
      for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++)for(let by=y-1;by<=y+3;by++){
        const bx=x+dx,bz=z+dz,id=world.block(bx,by,bz);
        // Never dig the walking level away. Mine only blocks at/above feet.
        if(by<y||!allowed.has(id))continue;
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
  function workRoute(world,p,task){
    const x=Math.floor(p.x),z=Math.floor(p.z),y=Math.round(p.y);
    if(Math.abs(p.y-y)>.12||!world.stand(x,y,z))return [];
    const start={x,z,parent:null},queue=[start],seen=new Set([key(x,z)]);
    for(let i=0;i<queue.length&&i<650;i++){
      const cur=queue[i],position={x:cur.x+.5,y,z:cur.z+.5};
      if(interaction(world,position,task)&&!(cur.x===task.x&&cur.z===task.z&&task.y>=y-1&&task.y<=y+1)){
        const path=[];for(let a=cur;a.parent;a=a.parent)path.push({x:a.x+.5,y,z:a.z+.5});
        return path.reverse();
      }
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=cur.x+dx,nz=cur.z+dz,k=key(nx,nz);
        if(Math.abs(nx-x)>16||Math.abs(nz-z)>16||seen.has(k)||!world.stand(nx,y,nz))continue;
        seen.add(k);queue.push({x:nx,z:nz,parent:cur});
      }
    }
    return [];
  }
  function requiredPick(id){return [56,14,73,74,129].includes(id)?3:[15,21].includes(id)?2:1;}
  function toolFor(inventory,id){
    const hot=inventory.slice(36,45);
    let index=-1;
    if(ores.has(id)||id===1||id===4){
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
  function materialFor(inventory,kind,preferred){
    const fallback=kind==='flatten'||kind==='platform'?[3,4,1,5,24,45,98]:[5,4,45,98,1,24,35,112,159,172,48,3,17,162];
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
    j.tasks=j.tasks.filter(t=>{
      for(let dy=0;dy<=4;dy++)for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++){
        if([18,161].includes(world.block(t.x+dx,t.y+dy,t.z+dz)))return true;
      }
      return false;
    });
    // Start with lower reachable logs; no digging building beams.
    j.tasks.sort((a,b)=>a.y-b.y||dist(a,center)-dist(b,center));
    j.tasks.splice(8);j.total=j.tasks.length;return j;
  }
  const dangerMobs=new Set([50,51,52,54,55,57,59,60,61,62,65,66,67,68]);
  const foodMobs=new Set([90,91,92,93,101]);

  function commandChoice(message,pending=false){
    const t=message.normalize('NFKC').replace(/(?:@?chappy|チャッピー|ちゃっぴー|チャッピイ)/ig,'').replace(/[\s、。,.:：!！?？「」]/g,'').toLowerCase();
    if(/^(?:コマンド|command)(?:は)?(?:あり|有り|有|オン|on|使用する|使って|使う)(?:で|にして|でお願い|お願いします|にする)?$/.test(t))return true;
    if(/^(?:コマンド|command)(?:は)?(?:なし|無し|無|オフ|off|使用しない|使わない|使わないで)(?:で|にして|でお願い|お願いします|にする)?$/.test(t))return false;
    if(pending&&/^(?:あり|有り|有|はい|yes|on)(?:で|お願いします|でお願い)?$/.test(t))return true;
    if(pending&&/^(?:なし|無し|無|いいえ|no|off)(?:で|お願いします|でお願い)?$/.test(t))return false;
    return null;
  }
  const commandBlocks={1:'stone',3:'dirt',4:'cobblestone',5:'planks',17:'log',24:'sandstone',35:'wool',45:'brick_block',48:'mossy_cobblestone',98:'stonebrick',112:'nether_brick',159:'stained_hardened_clay',172:'hardened_clay'};
  function jobMaterial(kind,message){
    if(kind==='flatten')return 3;
    if(/石レンガ/.test(message))return 98;
    if(/レンガ/.test(message))return 45;
    if(/砂岩/.test(message))return 24;
    if(/丸石/.test(message))return 4;
    if(/石で|石の/.test(message))return 1;
    if(/木|板材/.test(message))return 5;
    return kind==='platform'?4:5;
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
    const translated=find(c);if(translated)return translated;
    const m=plain(c).replace(/§[0-9a-fk-or]/ig,'').match(/^<([A-Za-z0-9_]{1,16})>\s*(.*)$/s);
    return m?{name:m[1],message:m[2]}:null;
  }
  function intent(message){
    const s=message.normalize('NFKC').replace(/(?:@?chappy|チャッピー|ちゃっぴー|チャッピイ|チャッピ)[、,：:!！?？\s]*/ig,'').trim();
    if(/待って|待機|止ま|ついてこない|ストップ|中止|キャンセル|作業やめ|しないで|やらないで|掘らないで|壊さないで|建てないで|stay|stop/i.test(s))return 'stay';
    if(/作業.*(状況|進捗|どう)|進捗|残り|job status/i.test(s))return 'jobstatus';
    if(/再開|続けて|resume/i.test(s))return 'resume';
    if(/自立.*(?:なし|オフ|やめ)|自動.*(?:なし|オフ)|auto off/i.test(s))return 'autoOff';
    if(/自立|サバイバル|自動生活|auto survival/i.test(s))return 'autoOn';
    if(/持ち物|持ち物確認|インベントリ|inventory/i.test(s))return 'inventory';
    if(/(?:できる[?？]|できるの[?？]?|何ができる|できますか|方法を教えて|やり方を教えて)/.test(s))return 'help';
    if(/(?:クラフト|作って).*(?:板材|棒|作業台)|(?:板材|棒|作業台).*(?:クラフト|作って)/.test(s))return 'craft';
    if(/整地|平らに|地面.*なら|土地.*なら|flatten/i.test(s))return 'flatten';
    if(/家を|家建て|建築|小屋|家作|家.*(?:建て|作[っる]|造)|house|build/i.test(s))return 'house';
    if(/足場|床|platform/i.test(s))return 'platform';
    if(/木を|木材|原木|伐採|木集|木.*(?:切|伐|取|集)|wood|chop/i.test(s))return 'wood';
    if(/採掘|掘って|鉱石|石を|丸石|ダイヤ|鉄を|mine/i.test(s))return 'mine';
    if(/守って|護衛|助けて|戦って|guard|protect/i.test(s))return 'guard';
    if(/上を向|顔.*上げ|こっち.*見|こっち向|こちら.*向|顔.*見|look/i.test(s))return 'look';
    if(/ついて|こっち|おいで|一緒に|集合|来て|きて|追従|follow|come/i.test(s))return 'follow';
    if(/体力|お腹|空腹|元気|health|status|状況/i.test(s))return 'status';
    if(/座標|どこ|位置|coords/i.test(s))return 'coords';
    if(/ありがとう|サンキュー|thanks/i.test(s))return 'thanks';
    if(/こんにちは|こんばんは|おはよう|やっほ|よろしく|hello|^hi$/i.test(s)||!s)return 'hello';
    if(/集め|建て|クラフト|作って|渡して/i.test(s))return 'unavailable';
    return 'help';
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
          this.health=r.f32();this.food=r.vint();if(this.health<=0){this.pauseWork('死亡したので作業を一時停止');this.mode='stay';this.path=[];this.say('やられちゃった…。復活するね。');setTimeout(()=>{if(!this.ended)this.send(packet(0x16,vi(0)));},1500);}break;
        case 0x07:this.cancelWork();this.abortInventory();this.pickups=[];this.eating=null;this.dimension=r.i32();r.u8();this.gameMode=r.u8();this.world.clear();this.entities.clear();this.position=null;this.path=[];break;
        case 0x08:{
          const p={x:r.f64(),y:r.f64(),z:r.f64(),yaw:r.f32(),pitch:r.f32()},f=r.u8(),old=this.position||{x:0,y:0,z:0,yaw:0,pitch:0};
          for(const [i,k] of ['x','y','z','yaw','pitch'].entries())if(f&(1<<i))p[k]+=old[k];
          this.position=p;this.path=[];this.send(posPacket(p,false));
          // Keep the spawn position acknowledgement exact, then lift the head.
          p.pitch=0;this.aimAt(this.ownerEntity(),true);
          if(this.state!=='playing'){this.state='playing';clearTimeout(this.timeout);this.show('参加成功！ 操作する人：'+this.owner+'。ゲーム内であり／なしを選んでね。');
            this.say('こんにちは！ Chappyだよ。コマンドあり・なし、どっちにする？「あり」か「なし」で答えてね。');this.promptSent=true;this.lastPromptAt=Date.now();this.timer=setInterval(()=>{try{this.tick();}catch(err){this.stop('Chappyだけ停止しました：'+(err?.message||'内部エラー'));}},100);}
          break;
        }
        case 0x0c:{const eid=r.vint(),uuid=r.uuid();this.entities.set(eid,{uuid,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32});break;}
        case 0x0d:{const id=r.vint(),collector=r.vint();this.entities.delete(id);if(collector===this.entityId)this.pickedUp=(this.pickedUp||0)+1;break;}
        case 0x0e:{const eid=r.vint(),object=r.i8();this.entities.set(eid,{object,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32,spawned:Date.now()});break;}
        case 0x0f:{const eid=r.vint(),mob=r.u8();this.entities.set(eid,{mob,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32});break;}
        case 0x13:{const n=r.vint();if(n>4096)throw Error('entity count');for(let i=0;i<n;i++)this.entities.delete(r.vint());break;}
        case 0x15:case 0x17:{const e=this.entities.get(r.vint());if(e){e.x+=r.i8()/32;e.y+=r.i8()/32;e.z+=r.i8()/32;}break;}
        case 0x18:{const e=this.entities.get(r.vint());if(e){e.x=r.i32()/32;e.y=r.i32()/32;e.z=r.i32()/32;}break;}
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
      const text=[...String(message)].slice(0,95).join('');
      if(!text)return false;
      // Never silently throw away a reply just because a status or greeting
      // was sent a moment earlier. User replies go ahead of progress updates.
      if(priority){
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
    survivalTick(){
      const p=this.position,now=Date.now();
      if(!this.auto)return (this.mode==='work'||this.mode==='stay')&&this.pickupTick();
      let threat=null,d=Infinity;
      for(const e of this.entities.values())if(dangerMobs.has(e.mob)&&dist(p,e)<d){d=dist(p,e);threat=e;}
      if(threat&&d<(threat.mob===50?8:4.5)){
        if(this.workAction)this.cancelAction();
        if(now-(this.lastEscape||0)>800){
          this.lastEscape=now;
          const candidates=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dz])=>({x:Math.floor(p.x)+dx*5+.5,y:Math.round(p.y),z:Math.floor(p.z)+dz*5+.5})).filter(t=>dist(t,threat)>d+1);
          candidates.sort((a,b)=>dist(b,threat)-dist(a,threat));
          for(const t of candidates){const path=route(this.world,p,t,0);if(path.length){this.path=path;break;}}
        }
        this.movePath();if(now-(this.lastDangerMessage||0)>12000){this.lastDangerMessage=now;this.say('敵が近いから、安全な場所へ避難するね。');}
        return true;
      }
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
      return this.playerEntity(this.owner);
    }
    systemChat(raw){
      // Command failure messages come from server, not another player's chat.
      if(!this.workAction||this.workAction.phase!=='command')return;
      let c;try{c=JSON.parse(raw);}catch{return;}
      if(/commands\.generic\.permission|commands\.generic\.notFound|commands\.generic\.usage/.test(c?.translate||'')){
        this.pauseWork('コマンドを使う権限がないみたい。許可されていなければ「コマンドなし」で続けられるよ。');
      }
    }
    command(text){
      if(this.commands!==true||!this.owner||this.state!=='playing'||!/^\/setblock [-0-9]+ [-0-9]+ [-0-9]+ minecraft:[a-z_]+ 0 (?:keep|destroy)$/.test(text))return false;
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
      this.cancelAction();
      if(this.job)this.job.paused=true;
      this.mode='stay';this.show('作業一時停止：'+reason);this.say(reason);
    }
    workStatus(){
      const j=this.job;
      return j?j.label+'：'+j.done+'/'+j.total+' 完了・残り'+j.tasks.length+'・見送り'+j.skipped+(j.paused?'（一時停止中）':'（作業中）'):'今は作業していないよ。';
    }
    startWork(kind,message){
      const center=this.ownerEntity();
      if(!center||dist(this.position,center)>18){this.say('作業する場所の近くで会おう。あなたの足元が分かってから始めるね。');return;}
      const j=makeJob(this.world,kind,center,workSize(message),message);
      if(j.error){this.say(j.error);return;}
      if(!j.total){this.say('この近くには作業対象がないよ。'+(j.skipped?'危険なブロックはそのままにしたよ。':''));return;}
      this.cancelWork();this.job=j;this.job.material=jobMaterial(kind,message);this.mode='work';this.lastPlan=0;
      this.show(this.workStatus());this.say(j.label+'を始めるよ。'+j.total+'ブロック、'+(this.commands?'コマンドあり。':'普通の道具と材料で作業するね。'));
    }
    finishTask(ok,reason=''){
      const j=this.job;if(!j||!j.tasks.length)return;
      const task=j.tasks[0];if(ok&&task.op==='dig')this.markPickup(task);
      this.cancelAction();j.tasks.shift();if(ok)j.done++;else j.skipped++;
      if(!j.tasks.length){
        if(this.returnFromResources())return;
        this.mode=this.auto?'auto':'stay';j.paused=true;
        this.say(j.label+'終了！ '+j.done+'/'+j.total+' 完了。'+(j.skipped?'見送り '+j.skipped+'個。':'全部できたよ。'));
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
        if(!e)continue;
        // Only living entities and players are relevant to placement safety;
        // treating other nearby entities conservatively is also safe.
        if(e.x+.3>task.x&&e.x-.3<task.x+1&&e.z+.3>task.z&&e.z-.3<task.z+1&&e.y+1.8>task.y&&e.y<task.y+1)return true;
      }
      return false;
    }
    supportInUse(task){
      for(const e of [this.position,...this.entities.values()]){
        if(!e)continue;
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
      const j=this.job,p=this.position,now=Date.now();if(!j||j.paused||!j.tasks.length){this.mode='stay';return;}
      const task=j.tasks[0],current=this.world.block(task.x,task.y,task.z),a=this.workAction;
      if(current<0){this.pauseWork('作業場所の地形が見えなくなったよ。近くへ戻ってから「再開」と言ってね。');return;}
      // A task only counts as performed after the server has reported the
      // actual resulting block, never merely after sending a packet.
      const done=task.op==='dig'?current===0:(a&&a.material!=null&&current===a.material);
      if(done){this.finishTask(!!a);return;}
      if(current!==task.expected){this.finishTask(false,'別のブロックに変わった');return;}
      if(task.op==='place'&&this.occupied(task)||task.op==='dig'&&this.supportInUse(task)){
        this.cancelAction();
        if(!task.blockedSince)task.blockedSince=now;
        if(now-task.blockedSince>12000)this.finishTask(false,'足元・人のいる場所');
        return;
      }
      task.blockedSince=0;
      if(a){
        if(a.phase==='dig'){
          if(!interaction(this.world,p,task)){this.cancelAction();return;}
          if(now>=a.finishAt){this.send(digPacket(2,task,a.face));a.phase='await';a.deadline=now+2200;}
          else if(now-(a.lastSwing||0)>450){this.send(packet(0x0a));a.lastSwing=now;}
        }else if(now>=a.deadline){
          if(a.phase==='command'){
            this.pauseWork('コマンドでブロックが変化しなかったよ。権限を確認するか「コマンドなし」にしてね。');return;
          }
          this.cancelAction();
          if(++task.attempts>=2)this.finishTask(false,'ゲーム側が変更を拒否');
        }
        return;
      }
      if(this.commands===true&&!j.normalOnly){
        const cmd=workCommand(task,task.material||j.material);
        if(!cmd){this.finishTask(false,'対象外');return;}
        if(this.chatQueue.length||now-Math.max(this.lastCommand||0,this.lastSay)<1100)return;
        this.workAction={task,phase:'command',material:task.op==='place'?(task.material||j.material):null,deadline:now+4000};
        if(!this.command(cmd)){this.pauseWork('コマンドは許可されていないよ。');return;}
        this.lastCommand=now;return;
      }
      const interactionPoint=interaction(this.world,p,task);
      if(!interactionPoint){
        if(now-this.lastPlan>900){this.lastPlan=now;this.path=workRoute(this.world,p,task);}
        if(this.movePath()){task.unreachableSince=0;return;}
        if(!task.unreachableSince)task.unreachableSince=now;
        if(now-task.unreachableSince>7000)this.finishTask(false,'安全な道がない');
        return;
      }
      task.unreachableSince=0;this.path=[];
      const item=task.op==='place'?materialFor(this.inventory,j.kind,task.material||j.material):toolFor(this.inventory,current);
      if(!item){if(this.resourceTick(task.op))return;this.pauseWork(task.op==='place'?'材料がないよ。Chappyに建材を渡して、ホットバーに入れてから「再開」と言ってね。':'必要なツルハシがないよ。道具を渡してから「再開」と言ってね。');return;}
      this.selectSlot(item.index);this.faceTask(interactionPoint.to);
      if(task.op==='dig'){
        this.send(packet(0x0a));this.send(digPacket(0,task,interactionPoint.face));
        this.workAction={task,phase:'dig',face:interactionPoint.face,finishAt:now+item.time,lastSwing:now};
      }else{
        this.workAction={task,phase:'await',material:item.slot.id,deadline:now+2200};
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
      if(isOwner)this.lastOwnerChat=Date.now();
      this.lastHeard=name+': '+message.slice(0,80);this.show('受信：'+this.lastHeard);
      if(!this.workAction&&!this.eating)this.aimAt(this.playerEntity(name)||this.ownerEntity(),true);
      this.responding=true;
      try{this.handleChat({name,message,isOwner,choice});}finally{this.responding=false;}
    }
    handleChat({name,message,isOwner,choice}){
      if(choice!==null&&isOwner){
        this.commands=choice;
        this.cancelAction();
        if(this.job&&this.job.tasks.length){this.job.paused=true;this.mode='stay';}
        this.say(choice?'コマンドありにしたよ。使える権限の範囲で作業するね。':'コマンドなし！ 自分で道具を使って作業するね。');
        this.show((choice?'コマンドあり':'コマンドなし')+'・指示待ち'+(this.job&&this.job.tasks.length?'（再開で続行）':''));
        const pending=this.pendingRequest;this.pendingRequest=null;
        if(pending)this.handleChat({...pending,isOwner:true,choice:null});
        return;
      }
      const action=intent(message);
      if(this.commands===null){
        if(isOwner&&action==='stay'){this.pendingRequest=null;this.say('お願いを取り消したよ。準備ができたらあり・なしを選んでね。');return;}
        if(isOwner&&['follow','guard','resume','flatten','house','platform','wood','mine','autoOn','craft'].includes(action)){
          this.pendingRequest={name,message};this.say('お願いは覚えたよ！ 最初に「あり」か「なし」と答えてね。選んだらすぐ始めるよ。');
        }else this.say(this.owner+'、まず「コマンドあり」か「コマンドなし」を選んでね。');
        this.lastPromptAt=Date.now();return;
      }
      if(action==='look'){this.aimAt(this.playerEntity(name)||this.ownerEntity(),true);this.say('こっちを見てるよ！ 何をしようか？');return;}
      if(['follow','stay','guard','resume','flatten','house','platform','wood','mine','autoOn','autoOff','craft'].includes(action)){
        if(!isOwner){this.say('操作は '+this.owner+' にお願いしてね。');return;}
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
        if(['flatten','house','platform','wood','mine'].includes(action)){this.startWork(action,message);return;}
        if(action==='resume'){
          if(!this.job||!this.job.tasks.length){this.say('再開できる作業はないよ。');return;}
          this.job.paused=false;this.mode='work';this.lastPlan=0;this.say('作業を再開するね。');this.show(this.workStatus());return;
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
      else if(action==='coords'&&this.position)this.say('今いる場所は '+[this.position.x,this.position.y,this.position.z].map(Math.floor).join(', ')+' だよ。');
      else if(action==='thanks')this.say('どういたしまして！一緒に遊ぼう。');
      else if(action==='hello')this.say('やっほー、'+name+'！ 何しようか？');
      else if(action==='unavailable')this.say('家・整地・採掘・木材・板材などのクラフトに対応。道具の本格クラフトとアイテム渡しはまだ未対応だよ。');
      else this.say('「'+message.slice(0,24)+'」をどう実行するか分からなかったよ。家・整地・木材・採掘・追従なら頼んでね。');
    }
    tick(){
      if(this.ended||this.state!=='playing'||!this.position||this.health<=0)return;
      const p=this.position;this.flushChat();
      if(this.commands===null){this.idleLook();if(Date.now()-this.lastPromptAt>30000){this.lastPromptAt=Date.now();this.say('コマンドあり？ なし？ チャットで答えてくれたら始めるよ。');}this.send(posPacket(p,this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z))));return;}
      if(this.inventoryTick()||this.eatTick()||this.survivalTick()){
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
      this.chatQueue=[];this.pendingRequest=null;this.world.clear();this.entities.clear();this.players.clear();this.show(message);
    }
  }
  if(testMode){globalThis.ChappyTest={Reader,bytes,vi,str,packet,loginPacket,posPacket,World,route,playerChat,intent,Companion,commandChoice,makeJob,workSize,workCommand,jobMaterial,readSlot,blockPos,digPacket,placePacket,interaction,workRoute,toolFor,materialFor,craftPlan,predictClick,inventoryClickPacket,foodPacket,nearbyNaturalLogs,totalItem,stackCount};return;}
  // Only show the companion control after THIS browser has opened a host
  // room. No room enumeration and no automatic joining other people's rooms.
  let hosted=null,bot=null,button=null,panel=null,status=null,owner=null,launch=null;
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
    status=document.createElement('p');status.textContent='参加後、チャットで「あり」「なし」。入力したホストの名前で「自立して」「家を建てて」などを頼めます。';status.style.cssText='font-size:12px;line-height:1.5;margin-bottom:0;';panel.append(status);
    root.append(panel);document.body.append(root);
    for(const event of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','keydown','keyup','wheel','click'])root.addEventListener(event,e=>e.stopPropagation());
    button.onclick=()=>{panel.hidden=!panel.hidden;};
    launch.onclick=()=>{
      if(bot&&!bot.ended){bot.stop();return;}
      if(!hosted){renderStatus('先に Invite で共有ワールドを開いてね。');return;}
      const name=owner.value.trim();if(!/^[A-Za-z0-9_]{1,16}$/.test(name)){renderStatus('ホストのゲーム内名前を入れてね。');return;}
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
  window.addEventListener('pagehide',()=>{try{bot?.stop();}catch{}});
})();
