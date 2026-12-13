import {japanese} from './japanese.mjs';

// Conservative segment bounds. Keep grazing hits and the original narrow phase.
export function lbMiss(p,h,e,m){
  return (e.c6<p.cE-h&&m.c6<p.cE-h)||(e.c6>p.cJ+h&&m.c6>p.cJ+h)||
    (e.c_<p.b2-h&&m.c_<p.b2-h)||(e.c_>p.cG+h&&m.c_>p.cG+h)||
    (e.c$<p.cD-h&&m.c$<p.cD-h)||(e.c$>p.cK+h&&m.c$>p.cK+h);
}

// Only share block states across the eight third-person probes. Never cache
// hit points, unloaded reads during a yield, or results across frames.
export function lbRay(renderer,index,world,start,end){
  const previous=lbProbe;
  if(!index||!renderer.lbStates)renderer.lbStates=[];
  lbProbe=renderer.lbStates;
  try{return FIW(world,start,end);}
  finally{
    lbProbe=previous;
    if(index===7||B())renderer.lbStates=null;
  }
}
export function lbRead(world,pos){
  if(!lbProbe)return F$B(world,pos);
  const {k:x,u:y,m:z}=pos;
  const key=(x*31+y*11+z)&127;
  const old=lbProbe[key];
  if(old&&old.x===x&&old.y===y&&old.z===z&&old.world===world)return old.state;
  const state=F$B(world,pos);
  if(!B())lbProbe[key]={x,y,z,world,state};
  return state;
}
export function lbLocale(map,language){
  if(language&&$rt_ustr(language)==='ja_JP'){
    for(const key in lbJa)Eu$(map,$rt_str(key),$rt_str(lbJa[key]));
  }
}
const filter='i=H35;r=new BBM;r.eqP=a;GW();s=new AAL;if(i===null){e=new Bl;e.c=1;e.d=1;F(e);}i=i;F0Z(s,Fu(Bs(GV,[i,r])));';
const chunk='case 9:$z=w.bk(z,y);if(B()){break _;}w=$z;';
export const playEdits=[
  [9095235,'', 'var lbProbe=null,lbJa='+JSON.stringify(japanese)+';\n'+[lbMiss,lbRay,lbRead,lbLocale].join('\n')+'\n'],
  [9096643,'F$B(a,n)','lbRead(a,n)'],
  [9100000,'F$B(a,o)','lbRead(a,o)'],
  // Movement collision scans. The chunk reference is local to one scan.
  [9111635,'function F5z(a,b,c){','function F5z(a,b,c){var lbChunk,lbX,lbZ;'],
  [9113868,chunk,'case 9:if(lbChunk&&lbX===z&&lbZ===y){w=lbChunk;}else{$z=w.bk(z,y);if(B()){break _;}w=lbChunk=$z;lbX=z;lbZ=y;}'],
  [9113971,'case 11:ba.bgT','case 11:if(w!==HLp.r)ba.bgT'],
  [10158125,filter,'if(a.lbFilter){s=a.lbFilter;}else{'+filter+'a.lbFilter=s;}'],
  [10158645,'h=b;p=Lu','h=b;if(lbMiss(p,h,e,m)){t=t+1|0;$p=5;continue _;}p=Lu'],
  [10165472,'FIW(c,y,bb)','lbRay(a,t,c,y,bb)'],
  [11772464,'case 2:De7(a);','case 2:lbLocale(a.bF,o);De7(a);']
];
