import {randomBytes} from 'node:crypto';
const token=()=>randomBytes(16).toString('hex');
const live=new Set(['pending','accepted','ready']);
const labels={pending:300000,accepted:600000,ready:600000,declined:90000,cancelled:90000,expired:90000};

// A short-lived, anonymous inbox keyed by the same browser lease as site presence.
// Public aliases are unrelated to the private browser or tab identifiers.
export class Invitations {
  constructor(now,limit){
    this.now=now;this.limit=limit;this.people=new Map();this.items=new Map();
  }
  prune(active){
    const now=this.now();
    for(const [id,item] of this.items){
      if(item.until<=now){
        if(item.state==='pending'||item.state==='accepted')this.transition(item,'expired');
        else this.items.delete(id);
      }
    }
    const retained=new Set(active);
    for(const item of this.items.values()){retained.add(item.from);retained.add(item.to);}
    for(const browser of this.people.keys())if(!retained.has(browser))this.people.delete(browser);
  }
  person(browser){
    if(!this.people.has(browser)){
      const id=token();
      this.people.set(browser,{id,name:'ゲスト '+id.slice(0,8).toUpperCase()});
    }
    return this.people.get(browser);
  }
  transition(item,state){
    item.state=state;item.until=this.now()+labels[state];
  }
  perform(browser,active,action,target){
    this.prune(active);
    if(!active.has(browser))return 'offline';
    if(action==='send'){
      const to=[...active].find(key=>key!==browser&&this.people.get(key)?.id===target);
      if(!to)return 'offline';
      const all=[...this.items.values()];
      if(all.some(i=>i.from===browser&&i.to===to&&i.created+60000>this.now())||
        all.some(i=>live.has(i.state)&&((i.from===browser&&i.to===to)||(i.from===to&&i.to===browser))))return 'already';
      if(this.items.size>=this.limit*2||
        all.filter(i=>i.from===browser&&i.created+60000>this.now()).length>=5||
        all.filter(i=>i.from===browser&&live.has(i.state)).length>=3||
        all.filter(i=>i.to===to&&live.has(i.state)).length>=3)return 'busy';
      const id=token(),item={id,from:browser,to,created:this.now()};
      this.person(browser);this.person(to);this.transition(item,'pending');
      this.items.set(id,item);return null;
    }
    const item=this.items.get(target);
    if(!item||![item.from,item.to].includes(browser))return 'unavailable';
    const recipient=item.to===browser;
    if(action==='accept'&&recipient&&item.state==='pending'){
      if(!active.has(item.from))return 'offline';
      this.transition(item,'accepted');
    }else if(action==='decline'&&recipient&&['pending','accepted'].includes(item.state))this.transition(item,'declined');
    else if(action==='ready'&&recipient&&item.state==='accepted'){
      if(!active.has(item.from))return 'offline';
      this.transition(item,'ready');
    }else if(action==='cancel'&&!recipient&&live.has(item.state))this.transition(item,'cancelled');
    else if(action==='dismiss'&&(!live.has(item.state)||item.state==='ready')){
      if(recipient)item.hideTo=true;else item.hideFrom=true;
      if(item.state==='ready'&&item.hideTo&&item.hideFrom)this.transition(item,'cancelled');
    }else return 'unavailable';
    return null;
  }
  snapshot(browser,active,includePeople,roomFor){
    this.prune(active);
    if(!active.has(browser))return {};
    const data={};
    if(includePeople){
      data.peers=[...active].filter(key=>key!==browser).map(key=>this.person(key));
      data.me=this.person(browser).name;
    }
    const items=[];
    for(const item of this.items.values()){
      const incoming=item.to===browser;
      if(!incoming&&item.from!==browser)continue;
      if(incoming?item.hideTo:item.hideFrom)continue;
      const peer=incoming?item.from:item.to;
      items.push({id:item.id,incoming,peer:this.person(peer).name,state:item.state,
        // Don't end the recipient's existing world before the host has a destination.
        ...(incoming&&item.state==='accepted'?{hostReady:active.has(item.from)&&Boolean(roomFor(item.from))}:{}),
        // Share only an active room code, and only with the consenting recipient.
        ...(incoming&&item.state==='ready'&&active.has(item.from)?{room:roomFor(item.from)||null}:{})});
    }
    if(items.length)data.invitations=items;
    return data;
  }
}
