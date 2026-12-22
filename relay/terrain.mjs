import {playEdits} from './play-edits.mjs';
// Runtime adaptation for the exact u53 JS build. Locations are UTF-8 byte
// offsets in the inflated Blob, not character indexes. No second JS decode.
const u53='722aece1a27cddc5a4c04f71a81f3d4a915f41a31c8a1608992517061d6ac5e1';

// The renderer iterates X, then Y, then Z. Storage uses X, Z, Y.
// Use the fast path only for aligned sections with confirmed air ID 0.
export function lbSection(cache,origin,registry,air){
  if(((origin.k|origin.u|origin.m)&15)!==0 || origin.u<0 || origin.u>=256 ||
     !registry || registry.jO?.f?.data?.[0]!==air)return null;
  const chunk=cache.bjr.data[(origin.k>>4)-cache.bez]?.data[(origin.m>>4)-cache.a63];
  const ids=chunk?.xT?.data[origin.u>>4]?.R8?.data;
  return ids?.length===4096?ids:null;
}
export function lbAdvance(it){
  const ids=it.lbIds,words=it.lbWords,base=it.a4F.cXj,pos=it.a5u;
  let n=it.lbIndex;
  while(n<4096){
    // X is contiguous in storage: compute the address once for each row
    // instead of decoding 3 coordinates for every empty block.
    const end=(n|15)+1;
    let index=((n&240)<<4)|((n>>4)&240)|(n&15);
    // A fully empty X row occupies eight aligned words. Skip all 16
    // blocks at once without an allocation, occupancy cache or geometry change.
    if(words && (n&15)===0){
      const i=index>>>1;
      if((words[i]|words[i+1]|words[i+2]|words[i+3]|
          words[i+4]|words[i+5]|words[i+6]|words[i+7])===0){
        n=end;continue;
      }
    }
    while(n<end && ids[index]===0){
      // An aligned 32-bit word containing two zero IDs is two empty blocks.
      // The view shares the section's memory; no copy or stale occupancy cache.
      if(words && !(index&1) && n+1<end && words[index>>>1]===0){n+=2;index+=2;}
      else{n++;index++;}
    }
    if(n===end)continue;
    it.lbIndex=n+1;
    pos.k=base.k+(n&15);pos.u=base.u+((n>>4)&15);pos.m=base.m+(n>>8);
    return 1;
  }
  it.lbIndex=4096;
  return 0;
}
export function lbWordView(ids){
  return ArrayBuffer.isView(ids) && ids.BYTES_PER_ELEMENT===2 && !(ids.byteOffset&3) &&
    ids.length===4096?new Uint32Array(ids.buffer,ids.byteOffset,2048):null;
}
export function lbTerrainBudget(){
  const value=typeof window==='undefined'?5:window.__lbTerrainBudgetMs;
  return Number.isFinite(value)?Math.max(3.5,Math.min(8,value)):5;
}
export function terrainEdits(hash){
  if(hash!==u53)return [];
  return [...playEdits,
    [9774548,'',lbSection.toString()+'\n'+lbAdvance.toString()+'\n'+lbWordView.toString()+'\n'+lbTerrainBudget.toString()+'\n'],
    [9776133,'u=$z;', 'u=$z;u.lbIds=lbSection(m,h,HXz,HLp.r);if(u.lbIds){u.lbWords=lbWordView(u.lbIds);u.lbIndex=0;u.a5u=new BJ;}'],
    [9776371,'case 13:$z=D3P(u);','case 13:$z=u.lbIds?lbAdvance(u):D3P(u);'],
    [9776844,'case 20:$z=F4A(u);','case 20:$z=u.lbIds?u.a5u:F4A(u);'],
    [9776931,'q=$z;w=Db(q);','q=$z;if(q===m.c2M){$p=13;continue _;}w=Db(q);'],
    // Keep the original deadline and queue. Check after a complete task,
    // never yield with shared block/light caches partially populated.
    [11548134,'f=HE7(d);','f=HE7(d);a.lbStart=d;a.lbBudget=lbTerrainBudget();'],
    [11548851,'if(Dc(b,HE7(g*1000000.0)))','if(g-a.lbStart<a.lbBudget && Dc(b,HE7(g*1000000.0)))']
  ].sort((a,b)=>a[0]-b[0]);
}
export function terrainLoader(hash){
  const edits=terrainEdits(hash);
  if(!edits.length)return '';
  const parts=[];
  let last=0;
  for(const [offset,old,code] of edits){
    parts.push('scriptBlob.slice('+last+','+offset+')',JSON.stringify(code));
    last=offset+old.length;
  }
  parts.push('scriptBlob.slice('+last+')');
  return 'scriptBlob=new Blob(['+parts.join(',')+'],{type:scriptBlob.type});';
}
