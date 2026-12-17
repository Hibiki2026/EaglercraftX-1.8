// Anonymous, bounded presence for successfully connected shared-world tabs.
// No usernames, IP history, world contents or persistent records.
const validId=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id);
export class OnlinePresence {
  constructor(now=Date.now,limit=512){
    this.now=now;this.limit=limit;this.entries=new Map();this.siteTabs=new Map();
  }
  prune(now){
    for(const [id,entry] of this.entries)if(entry.authorizedUntil<=now)this.entries.delete(id);
  }
  authorize(id,room){
    if(!validId(id)||typeof room!=='string'||!room)return false;
    const now=this.now();this.prune(now);
    const old=this.entries.get(id);
    if(!old&&this.entries.size>=this.limit)return false;
    this.entries.set(id,{room,authorizedUntil:now+90000,
      activeUntil:old?.room===room?old.activeUntil:0,seq:old?.seq??-1});
    return true;
  }
  update(id,seq,active){
    const now=this.now();this.prune(now);
    if(!validId(id)||!Number.isSafeInteger(seq)||seq<0||seq>1000000000)return null;
    const entry=this.entries.get(id);
    if(!entry)return null; // A ping/home page cannot register itself.
    if(seq>entry.seq){
      entry.seq=seq;
      entry.activeUntil=active?now+45000:0;
      entry.authorizedUntil=now+90000;
    }
    let total=0,room=0;
    for(const other of this.entries.values())if(other.activeUntil>now){
      total++;if(other.room===entry.room)room++;
    }
    return {total,room};
  }
  // Every open site tab has its own lease; tabs from the same browser profile
  // share an anonymous browser ID so opening the game does not double-count.
  updateSite(id,browser,seq,active){
    if(!validId(id)||!validId(browser)||!Number.isSafeInteger(seq)||seq<0||seq>1000000000)return null;
    const now=this.now();
    for(const [key,tab] of this.siteTabs)if(tab.expires<=now)this.siteTabs.delete(key);
    const old=this.siteTabs.get(id);
    if(old&&old.browser!==browser)return null;
    if(!old&&this.siteTabs.size>=this.limit*2)return null;
    if(!old||seq>old.seq)this.siteTabs.set(id,{browser,seq,activeUntil:active?now+90000:0,expires:now+120000});
    const browsers=new Set();
    for(const tab of this.siteTabs.values())if(tab.activeUntil>now)browsers.add(tab.browser);
    return browsers.size;
  }
}
export function onlineHandler(presence,origin,req,res,path){
  if(path!=='/online-presence'&&path!=='/online-leave')return false;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'){
    res.writeHead(403).end();return true;
  }
  req.resume();
  const rawSeq=req.headers['x-hibiki-presence-seq'];
  const seq=typeof rawSeq==='string'&&/^\d{1,10}$/.test(rawSeq)?Number(rawSeq):NaN;
  const id=req.headers['x-hibiki-presence'],active=path==='/online-presence';
  const site=presence.updateSite(id,req.headers['x-hibiki-browser'],seq,active);
  if(site===null){res.writeHead(409).end();return true;}
  const room=presence.update(id,seq,active&&req.headers['x-hibiki-room-active']==='1');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify({site,total:room?.total??0,room:room?.room??0}));return true;
}
