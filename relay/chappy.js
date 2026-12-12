/* Chappy companion - an opt-in, local, headless guest for Hibiki shared worlds.
 * No AI service, credentials, server process, chat upload, or admin commands.
 * This prototype speaks the 1.8 LAN packet format; do not enable on production
 * until a real host/guest session has been verified with the current client.
 */
(() => {
  'use strict';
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
      const sections=whole?new Map():(this.chunks.get(k)||new Map());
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
      const a=c.get(y>>4);return a?a[((y&15)<<8)|((z&15)<<4)|(x&15)]>>4:0;
    }
    change(x,y,z,state){
      const c=this.chunks.get(key(x>>4,z>>4));if(!c||y<0||y>255)return;
      let a=c.get(y>>4);if(!a){a=new Uint16Array(4096);c.set(y>>4,a);}
      a[((y&15)<<8)|((z&15)<<4)|(x&15)]=state;
    }
    stand(x,y,z){
      return floorBlocks.has(this.block(x,y-1,z))&&passBlocks.has(this.block(x,y,z))&&passBlocks.has(this.block(x,y+1,z));
    }
  }
  // Bounded A* on known level ground. No teleporting or walking through
  // unknown chunks. Return the closest safely reachable cell when necessary.
  function route(world,p,target){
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
      if(cur.h<=2) {best=cur;break;}
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const x=cur.x+dx,z=cur.z+dz,g=cur.g+1,k=key(x,z);
        if(Math.abs(x-x0)>24||Math.abs(z-z0)>24||!world.stand(x,y,z)||(seen.has(k)&&seen.get(k)<=g))continue;
        seen.set(k,g);open.push({x,z,g,h:heur(x,z),parent:cur});
      }
    }
    const result=[];while(best.parent){result.push({x:best.x+.5,y,z:best.z+.5});best=best.parent;}
    return result.reverse();
  }
  function plain(c){if(typeof c==='string')return c;if(Array.isArray(c))return c.map(plain).join('');if(!c||typeof c!=='object')return '';
    return String(c.text||'')+(c.extra?plain(c.extra):'');}
  function playerChat(raw){
    let c;try{c=JSON.parse(raw);}catch{return null;}
    if(c?.translate==='chat.type.text'&&Array.isArray(c.with))return {name:plain(c.with[0]),message:plain(c.with[1])};
    const m=plain(c).match(/^<([A-Za-z0-9_]{1,16})>\s*(.*)$/s);
    return m?{name:m[1],message:m[2]}:null;
  }
  function intent(message){
    const s=message.replace(/(?:@?chappy|チャッピー|ちゃっぴー|チャッピイ)[、,：:!！?？\s]*/ig,'').trim();
    if(/待って|止ま|ついてこない|ストップ|stay|stop/i.test(s))return 'stay';
    if(/守って|護衛|助けて|戦って|guard|protect/i.test(s))return 'guard';
    if(/ついて|こっち|おいで|一緒に|集合|follow|come/i.test(s))return 'follow';
    if(/体力|お腹|空腹|元気|health|status|状況/i.test(s))return 'status';
    if(/座標|どこ|位置|coords/i.test(s))return 'coords';
    if(/ありがとう|サンキュー|thanks/i.test(s))return 'thanks';
    if(/こんにちは|こんばんは|おはよう|やっほ|よろしく|hello|^hi$/i.test(s)||!s)return 'hello';
    if(/掘って|集め|建て|建築|クラフト|木を|鉱石|作って|渡して/i.test(s))return 'unavailable';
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
        case 0x02:{const m=playerChat(r.string());if(m)this.chat(m);break;}
        case 0x06:
          this.health=r.f32();this.food=r.vint();if(this.health<=0){this.mode='stay';this.path=[];this.say('やられちゃった…。復活するね。');setTimeout(()=>{if(!this.ended)this.send(packet(0x16,vi(0)));},1500);}break;
        case 0x07:this.dimension=r.i32();this.world.clear();this.entities.clear();this.position=null;this.path=[];break;
        case 0x08:{
          const p={x:r.f64(),y:r.f64(),z:r.f64(),yaw:r.f32(),pitch:r.f32()},f=r.u8(),old=this.position||{x:0,y:0,z:0,yaw:0,pitch:0};
          for(const [i,k] of ['x','y','z','yaw','pitch'].entries())if(f&(1<<i))p[k]+=old[k];
          this.position=p;this.path=[];this.send(posPacket(p,false));
          if(this.state!=='playing'){this.state='playing';clearTimeout(this.timeout);this.show('参加成功！ ゲーム内で「チャッピー」と話しかけてね。');
            this.say('こんにちは！ Chappyだよ。チャッピー、ついてきて、と言ってね。');this.timer=setInterval(()=>this.tick(),100);}
          break;
        }
        case 0x0c:{const eid=r.vint(),uuid=r.uuid();this.entities.set(eid,{uuid,x:r.i32()/32,y:r.i32()/32,z:r.i32()/32});break;}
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
    say(message){
      if(this.state!=='playing'||Date.now()-this.lastSay<900)return;
      this.lastSay=Date.now();this.send(packet(1,str([...message].slice(0,95).join(''))));
    }
    chat({name,message}){
      if(name.toLowerCase()==='chappy'||!/(?:chappy|チャッピー|ちゃっぴー)/i.test(message))return;
      const action=intent(message);
      if(['follow','stay','guard'].includes(action)){
        if(this.owner&&this.owner.toLowerCase()!==name.toLowerCase()){this.say('操作は '+this.owner+' にお願いしてね。');return;}
        if(!this.owner)this.owner=name;
        this.mode=action;this.path=[];
        const reply={follow:'了解！安全に歩ける道を探してついていくね。',stay:'ここで待つね。',guard:'近くの敵から守るよ。危ない時は知らせるね。'};
        this.say(reply[action]);this.show('参加中・'+({follow:'追従',stay:'待機',guard:'護衛'}[action])+' / '+this.owner);return;
      }
      if(action==='status')this.say('体力 '+Math.round(this.health)+'/20、満腹度 '+this.food+'/20。'+({stay:'待機中。',follow:'追従中。',guard:'護衛中。'}[this.mode]||''));
      else if(action==='coords'&&this.position)this.say('今いる場所は '+[this.position.x,this.position.y,this.position.z].map(Math.floor).join(', ')+' だよ。');
      else if(action==='thanks')this.say('どういたしまして！一緒に遊ぼう。');
      else if(action==='hello')this.say('やっほー、'+name+'！ 何しようか？');
      else if(action==='unavailable')this.say('採掘や建築はまだできないよ。ついていく・待つ・護衛なら任せて。');
      else this.say('「ついてきて」「待って」「守って」「体力」「座標」なら分かるよ！');
    }
    tick(){
      if(this.ended||this.state!=='playing'||!this.position||this.health<=0)return;
      const p=this.position;
      let target;
      if(this.owner){for(const e of this.entities.values())if(e.uuid&&this.players.get(e.uuid)?.toLowerCase()===this.owner.toLowerCase()){target=e;break;}}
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
      }else this.path=[];
      const grounded=this.world.stand(Math.floor(p.x),Math.round(p.y),Math.floor(p.z));
      this.send(posPacket(p,grounded));
    }
    stop(message='Chappyが退出しました'){
      if(this.ended)return;this.ended=true;this.state='closed';clearTimeout(this.timeout);clearInterval(this.timer);
      try{this.dc?.close();}catch{}try{this.pc?.close();}catch{}try{this.signal?.close();}catch{}
      this.world.clear();this.entities.clear();this.players.clear();this.show(message);
    }
  }
  if(testMode){globalThis.ChappyTest={Reader,bytes,vi,str,packet,loginPacket,posPacket,World,route,playerChat,intent,Companion};return;}
  // Only show the companion control after THIS browser has opened a host
  // room. No room enumeration and no automatic joining other people's rooms.
  let hosted=null,bot=null,button=null,panel=null,status=null,owner=null,launch=null;
  function renderStatus(message,state){if(status)status.textContent=message;if(launch)launch.textContent=bot&&!bot.ended?'退出させる':'AIを呼ぶ';if(button)button.textContent=state==='playing'?'Chappy ✓':state==='connecting'||state==='login'||state==='loading'?'Chappy …':'Chappy AI';if(panel&&state==='closed'&&hosted)panel.hidden=false;}
  function makePanel(){
    if(button)return;
    const root=document.createElement('div');
    root.style.cssText='position:fixed;right:12px;top:calc(env(safe-area-inset-top,0px) + 88px);z-index:2147483000;font:14px system-ui,sans-serif;color:white;text-align:left;touch-action:manipulation;';
    button=document.createElement('button');button.textContent='Chappy AI';
    button.style.cssText='padding:9px 13px;border-radius:12px;background:#142536dd;color:#b8f7e1;border:1px solid #80d6bb;font:600 14px system-ui;box-shadow:0 3px 12px #0006;';
    button.hidden=!hosted;root.append(button);
    panel=document.createElement('div');panel.hidden=true;
    panel.style.cssText='width:min(285px,80vw);background:#142536f5;border:1px solid #80d6bb;border-radius:14px;margin-top:7px;padding:13px;box-sizing:border-box;';
    const title=document.createElement('strong');title.textContent='Chappy — 仲間AI（試作）';panel.append(title);
    const description=document.createElement('p');description.textContent='無料・端末内AI。共有中のワールドに1人のプレイヤーとして参加します。';description.style.cssText='font-size:12px;line-height:1.5;';panel.append(description);
    owner=document.createElement('input');owner.placeholder='操作する人の名前（任意）';owner.maxLength=16;
    owner.style.cssText='box-sizing:border-box;width:100%;padding:9px;border-radius:6px;border:1px solid #64748b;background:#0c1825;color:white;font:16px system-ui;';
    panel.append(owner);
    launch=document.createElement('button');launch.textContent='AIを呼ぶ';launch.style.cssText='margin-top:9px;width:100%;padding:10px;border:0;border-radius:8px;background:#83e8c2;color:#10342d;font-weight:bold;';
    panel.append(launch);
    status=document.createElement('p');status.textContent='ゲーム内チャットで「チャッピー ついてきて」';status.style.cssText='font-size:12px;line-height:1.5;margin-bottom:0;';panel.append(status);
    root.append(panel);document.body.append(root);
    for(const event of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','keydown','keyup','wheel','click'])root.addEventListener(event,e=>e.stopPropagation());
    button.onclick=()=>{panel.hidden=!panel.hidden;};
    launch.onclick=()=>{
      if(bot&&!bot.ended){bot.stop();return;}
      if(!hosted){renderStatus('先に Invite で共有ワールドを開いてね。');return;}
      const name=owner.value.trim();if(name&&!/^[A-Za-z0-9_]{1,16}$/.test(name)){renderStatus('ゲーム内の英数字の名前を入れてね。');return;}
      bot=new Companion(hosted.code,name,renderStatus);try{bot.start();panel.hidden=true;}catch(err){bot.stop('接続を開始できません: '+err.message);}
    };
  }
  const Original=window.WebSocket;
  window.WebSocket=new Proxy(Original,{construct(target,args){
    const socket=Reflect.construct(target,args);
    let url;try{url=new URL(args[0],location.href);}catch{return socket;}
    if(url.host===location.host&&/^\/relay\/?$/.test(url.pathname)){
      socket.addEventListener('message',async e=>{
        try{
          const b=new Uint8Array(e.data instanceof Blob?await e.data.arrayBuffer():e.data);
          if(b.length>=8&&b[0]===0&&b[1]===1&&b[2]===1&&b[3]===b.length-4){
            const code=dec.decode(b.subarray(4));
            if(!/^[A-Z0-9]{5,12}$/i.test(code))return;
            hosted={code,socket};makePanel();button.hidden=false;
            socket.addEventListener('close',()=>{if(hosted?.socket===socket){hosted=null;button.hidden=true;panel.hidden=true;bot?.stop();}});
          }
        }catch{}
      });
    }
    return socket;
  }});
  window.addEventListener('pagehide',()=>bot?.stop());
})();
