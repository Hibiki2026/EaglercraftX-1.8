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
  const ids=it.lbIds,base=it.a4F.cXj,pos=it.a5u;
  for(let n=it.lbIndex;n<4096;n++){
    const x=n&15,y=(n>>4)&15,z=n>>8;
    if(ids[(y<<8)|(z<<4)|x]===0)continue;
    it.lbIndex=n+1;
    pos.k=base.k+x;pos.u=base.u+y;pos.m=base.m+z;
    return 1;
  }
  return 0;
}
export function terrainEdits(hash){
  if(hash!==u53)return [];
  return [...playEdits,
    [9774548,'',lbSection.toString()+'\n'+lbAdvance.toString()+'\n'],
    [9776133,'u=$z;', 'u=$z;u.lbIds=lbSection(m,h,HXz,HLp.r);if(u.lbIds){u.lbIndex=0;u.a5u=new BJ;}'],
    [9776371,'case 13:$z=D3P(u);','case 13:$z=u.lbIds?lbAdvance(u):D3P(u);'],
    [9776844,'case 20:$z=F4A(u);','case 20:$z=u.lbIds?u.a5u:F4A(u);'],
    [9776931,'q=$z;w=Db(q);','q=$z;if(q===m.c2M){$p=13;continue _;}w=Db(q);'],
    // Keep the original deadline and queue. Check after a complete task,
    // never yield with shared block/light caches partially populated.
    [11548134,'f=HE7(d);','f=HE7(d);a.lbStart=d;'],
    [11548851,'if(Dc(b,HE7(g*1000000.0)))','if(g-a.lbStart<5 && Dc(b,HE7(g*1000000.0)))']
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
