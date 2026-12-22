import {terrainLoader} from './terrain.mjs';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {WebSocket, WebSocketServer} from 'ws';
import {Lobby} from './protocol.mjs';
import {OnlinePresence,onlineHandler} from './online.mjs';

const port = Number(process.env.PORT || 8111);
const onRender = process.env.RENDER === 'true';
const host = onRender ? '0.0.0.0' : '127.0.0.1';
const origin = new URL(process.env.PUBLIC_ORIGIN || (onRender
  ? process.env.RENDER_EXTERNAL_URL : 'http://127.0.0.1:' + port)).origin;

// A bounded, same-origin HTTP transport for the dedicated relay. It carries
// the same binary messages as the native socket, never arbitrary URLs.
function relayClient() {
  const Native = window.WebSocket;
  const endpoint = '/relay-http/';
  function request(action, token, body, method = 'POST') {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    const headers = {};
    if (token) headers['X-Relay-Session'] = token;
    if(action==='open'&&window.__lbPresenceId)headers['X-Hibiki-Presence']=window.__lbPresenceId;
    if (body) headers['Content-Type'] = 'application/octet-stream';
    return fetch(endpoint + action, {method, headers, body, signal:ctl.signal,
      credentials:'same-origin', cache:'no-store'}).then(async res => {
      if (!res.ok) throw Error('Relay HTTP ' + res.status);
      return {bytes:await res.arrayBuffer(), close:res.headers.get('X-Relay-Close')};
    }).finally(() => clearTimeout(timer));
  }
  class HttpSocket extends EventTarget {
    constructor(url) {
      super();
      this.url = String(url);
      this.readyState = 0;
      this.binaryType = 'blob';
      this.bufferedAmount = 0;
      this.protocol = this.extensions = '';
      this.CONNECTING=0; this.OPEN=1; this.CLOSING=2; this.CLOSED=3;
      this.queue = [];
      this.begin();
    }
    fire(event) {
      this.dispatchEvent(event);
      const handler = this['on'+event.type];
      if (typeof handler === 'function') handler.call(this, event);
    }
    async begin() {
      try {
        const result = await request('open');
        this.token = new TextDecoder().decode(result.bytes);
        if (!/^[a-f0-9]{48}$/.test(this.token)) throw Error('Invalid session');
        if (this.readyState !== 0) { request('close', this.token).catch(()=>{}); return; }
        this.readyState = 1;
        this.fire(new Event('open'));
        this.poll();
      } catch { this.fail(); }
    }
    async poll() {
      try {
        while (this.readyState === 1) {
          const result = await request('poll', this.token, undefined, 'GET');
          const data = result.bytes, view = new DataView(data);
          let pos = 0;
          let deadline = performance.now() + 8;
          while (pos < data.byteLength && this.readyState === 1) {
            if (pos+4 > data.byteLength) throw Error('Truncated frame');
            const n = view.getUint32(pos); pos += 4;
            if (n > 65552 || pos+n > data.byteLength) throw Error('Invalid frame');
            if(!this.checkedHello){
              this.checkedHello=true;
              if(n===11&&view.getUint8(pos)===0&&view.getUint8(pos+1)===1&&
                 view.getUint8(pos+2)===1&&view.getUint8(pos+3)===7){
                this.onlineHost=true;
                if(typeof window.dispatchEvent==='function')
                  window.dispatchEvent(new CustomEvent('lb-online-link',{detail:{link:this,active:true}}));
              }
            }
            const bytes = data.slice(pos,pos+n); pos += n;
            this.fire(new MessageEvent('message', {data:this.binaryType === 'arraybuffer' ? bytes : new Blob([bytes])}));
            // A chunk burst must not monopolize the browser thread. Yield
            // between complete packets, preserving the reliable FIFO stream.
            if(pos < data.byteLength && performance.now() >= deadline){
              await new Promise(resolve=>setTimeout(resolve,0));
              deadline=performance.now()+8;
            }
          }
          if (result.close) { this.finish(Number(result.close)); return; }
        }
      } catch { if (this.readyState === 1) this.fail(); }
    }
    send(data) {
      if (this.readyState === 0) throw new DOMException('Not connected', 'InvalidStateError');
      if (this.readyState !== 1) return;
      let bytes;
      if (data instanceof Blob) bytes = data;
      else if (data instanceof ArrayBuffer) bytes = data.slice(0);
      else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice().buffer;
      else throw new TypeError('Relay requires binary data');
      const size = bytes instanceof Blob ? bytes.size : bytes.byteLength;
      if (size > 65552 || this.bufferedAmount + size > 1048576) { this.fail(); return; }
      this.bufferedAmount += size;
      this.queue.push({bytes,size});
      if (!this.draining && !this.scheduled) {
        this.scheduled = true;
        setTimeout(() => { this.scheduled = false; this.drain(); },0);
      }
    }
    async drain() {
      if (this.draining || this.readyState === 3 || !this.token) return;
      this.draining = true;
      try {
        while (this.queue.length && this.readyState !== 3) {
          let size=0, items=[];
          while (this.queue.length && size+this.queue[0].size+4 <= 262144) {
            const item=this.queue.shift(); items.push(item); size+=item.size+4;
          }
          const data = new Uint8Array(size), view = new DataView(data.buffer);
          let pos=0;
          for (const item of items) {
            view.setUint32(pos,item.size); pos+=4;
            data.set(new Uint8Array(item.bytes instanceof Blob ? await item.bytes.arrayBuffer() : item.bytes),pos); pos+=item.size;
          }
          if (this.readyState === 3) return;
          await request('send',this.token,data);
          this.bufferedAmount=Math.max(0,this.bufferedAmount-items.reduce((sum,x)=>sum+x.size,0));
        }
      } catch { this.fail(); }
      finally { this.draining=false; }
      if (this.readyState === 2) this.end();
    }
    close() {
      if (this.readyState >= 2) return;
      if (this.readyState === 0) { this.finish(1000); return; }
      this.readyState=2;
      if (!this.draining) { if(this.queue.length) this.drain(); else this.end(); }
    }
    end() {
      if (this.ending || this.readyState === 3) return;
      this.ending=true;
      request('close',this.token).catch(()=>{}).finally(()=>this.finish(1000));
    }
    fail() {
      if (this.readyState === 3) return;
      if(this.token) request('close',this.token).catch(()=>{});
      this.fire(new Event('error'));
      this.finish(1006);
    }
    finish(code) {
      if (this.readyState === 3) return;
      this.readyState=3; this.queue.length=0; this.bufferedAmount=0;
      if(this.onlineHost&&typeof window.dispatchEvent==='function')
        window.dispatchEvent(new CustomEvent('lb-online-link',{detail:{link:this,active:false}}));
      this.fire(new CloseEvent('close',{code,wasClean:code===1000,reason:''}));
    }
  }
  window.WebSocket = new Proxy(Native, {
    construct(target,args) {
      const u = new URL(args[0],location.href);
      const same = u.host===location.host && u.protocol===(location.protocol==='https:'?'wss:':'ws:');
      if(same && /^\/relay\/?$/.test(u.pathname) && !u.search && !u.hash) return new HttpSocket(u.href);
      return Reflect.construct(target,args);
    }
  });
}
function makeHttpRelay(lobby, origin) {
  const sessions = new Map();
  let queued=0;
  function drop(s) { queued-=s.size; s.size=0; s.frames.length=0; }
  function flush(s, idle=false) {
    if(!s.wait || (!s.frames.length && s.readyState===1 && !idle)) return;
    const res=s.wait; s.wait=null; clearTimeout(s.timer);
    const body=s.frames.length===1?s.frames[0]:Buffer.concat(s.frames,s.size); drop(s);
    if(s.readyState===3) res.setHeader('X-Relay-Close',String(s.code));
    res.setHeader('Content-Type','application/octet-stream');
    res.end(body);
    if(s.readyState===3) sessions.delete(s.id);
  }
  function close(s, code=1000) {
    if(s.readyState===3) return;
    s.readyState=3; s.code=code; s.touched=Date.now();
    lobby.remove(s);
    flush(s);
  }
  function create(presenceId) {
    const id=randomBytes(24).toString('hex');
    const s={id,presenceId, readyState:1, code:1000, frames:[], size:0, touched:Date.now(),
      get bufferedAmount(){return this.size;},
      send(data) {
        if(this.readyState!==1) return;
        const bytes=Buffer.isBuffer(data)?data:ArrayBuffer.isView(data)?
          Buffer.from(data.buffer,data.byteOffset,data.byteLength):Buffer.from(data);
        if(bytes.length>65552 || this.size+bytes.length+4>1048576 || queued+bytes.length+4>12582912) {
          drop(this); close(this,1011); return;
        }
        const frame=Buffer.allocUnsafe(bytes.length+4);
        frame.writeUInt32BE(bytes.length); bytes.copy(frame,4);
        this.frames.push(frame); this.size+=frame.length; queued+=frame.length;
        // Messages produced together (e.g. a chunk batch) can share the
        // waiting response. Do not force a whole extra HTTP poll for the
        // remainder of a synchronous burst; no fixed batching delay.
        if(this.wait && !this.flushScheduled){
          this.flushScheduled=true;
          queueMicrotask(()=>{this.flushScheduled=false;flush(this);});
        }
      },
      close(code){close(this,code);}
    };
    sessions.set(id,s);
    lobby.attach(s,{role:'new',until:Date.now()+8000,nativeOnly:false});
    return s;
  }
  setInterval(()=>{
    for(const s of sessions.values()) if(Date.now()-s.touched>45000) {
      close(s); drop(s); sessions.delete(s.id);
    }
  },5000).unref();
  return function handle(req,res,path) {
    if(!path.startsWith('/relay-http/')) return false;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    const action=path.slice(12), post=req.method==='POST';
    const reject=(status)=>res.writeHead(status).end();
    if(req.headers['sec-fetch-site']==='cross-site' || (req.headers.origin && req.headers.origin!==origin) ||
      (post && req.headers.origin!==origin)) { reject(403); return true; }
    if(action==='open' && post) {
      if(sessions.size>=96 || lobby.sockets.size>=192) { reject(503); return true; }
      req.resume();
      const s=create(req.headers['x-hibiki-presence']);
      res.setHeader('Content-Type','text/plain');
      res.end(s.id); return true;
    }
    const s=sessions.get(req.headers['x-relay-session']);
    if(!s){reject(410);return true;}
    s.touched=Date.now();
    if(action==='poll' && req.method==='GET') {
      if(s.wait){reject(409);return true;}
      s.wait=res;
      res.on('close',()=>{if(s.wait===res){s.wait=null;clearTimeout(s.timer);}});
      // Incoming frames still flush immediately. Stay below the 25s client timeout.
      s.timer=setTimeout(()=>flush(s,true),18000);
      flush(s);return true;
    }
    if(action==='close' && post) {
      req.resume(); close(s); drop(s); sessions.delete(s.id);
      res.end();return true;
    }
    if(action!=='send'||!post||s.readyState!==1){reject(400);return true;}
    if(req.headers['content-type']!=='application/octet-stream'){reject(415);return true;}
    let chunks=[],size=0;
    req.on('error',()=>{close(s,1011);});
    req.on('data',chunk=>{
      size+=chunk.length;
      if(size>262144){chunks=[];close(s,1009);req.destroy();return;}
      chunks.push(chunk);
    });
    req.on('end',()=>{
      if(size>262144||s.readyState!==1){reject(400);return;}
      const body=Buffer.concat(chunks,size), frames=[];
      for(let i=0;i<body.length;) {
        if(i+4>body.length){reject(400);return;}
        const n=body.readUInt32BE(i);i+=4;
        if(n>65552||i+n>body.length){reject(400);return;}
        frames.push(body.subarray(i,i+n));i+=n;
      }
      try {
        for(const frame of frames) { if(s.readyState!==1) break; lobby.receive(s,frame); }
        res.end();
      } catch(err){console.error('HTTP relay protocol error',err.name);close(s,1011);reject(500);}
    });
    return true;
  };
}
async function probeHttp(base) {
  const ids=[];
  async function call(action,id,body,method='POST'){
    const headers={Origin:origin};
    if(id)headers['X-Relay-Session']=id;
    if(body)headers['Content-Type']='application/octet-stream';
    const r=await fetch(base+'/relay-http/'+action,{method,headers,body,signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return Buffer.from(await r.arrayBuffer());
  }
  async function open(){const id=(await call('open')).toString();ids.push(id);return id;}
  async function send(id,data){const b=Buffer.alloc(data.length+4);b.writeUInt32BE(data.length);Buffer.from(data).copy(b,4);await call('send',id,b);}
  async function poll(id){const b=await call('poll',id,undefined,'GET');if(b.length<5)throw Error('Empty packet');return b.subarray(4,4+b.readUInt32BE());}
  try {
    const ping=await open();await send(ping,[0,3,1,0]);
    const pong=await poll(ping);if(pong[0]!==0x69||pong[1]!==1)throw Error('Bad ping');
    const host=await open();await send(host,[0,1,1,0]);const code=await poll(host);
    if(code[0]!==0||code[1]!==1||code[3]!==7)throw Error('Bad host');
    const guest=await open();await send(guest,[0,2,1,7,...code.subarray(4,11)]);
    const hello=await poll(guest);if(hello[0]!==0||hello[1]!==2)throw Error('Bad guest');
    return 'ok (ping, host, join)';
  }catch(err){return err.message;}
  finally{await Promise.all(ids.map(id=>call('close',id).catch(()=>{})));}
}

async function probeBrowser(base) {
  const browser={WebSocket};
  const loc=new URL(base);
  class TestCloseEvent extends Event {
    constructor(type,init){super(type);Object.assign(this,init);}
  }
  const context={window:browser,location:loc,URL,EventTarget,Event,MessageEvent,
    CloseEvent:TestCloseEvent,DOMException,Blob,TextDecoder,ArrayBuffer,DataView,
    Uint8Array,AbortController,setTimeout,clearTimeout,performance,
    fetch:(url,opts)=>fetch(new URL(url,base),{...opts,headers:{...opts.headers,Origin:origin}})};
  try{
    runInNewContext('('+relayClient.toString()+')();',context);
    return await new Promise(resolve=>{
      let done=false;
      const socket=new browser.WebSocket(base.replace(/^http/,'ws')+'/relay/');
      socket.binaryType='arraybuffer';
      const timer=setTimeout(()=>finish('timeout'),18000);
      function finish(result){
        if(done)return;done=true;clearTimeout(timer);socket.close();resolve(result);
      }
      socket.addEventListener('open',()=>socket.send(Uint8Array.of(0,3,1,0)));
      socket.addEventListener('message',e=>{
        const bytes=new Uint8Array(e.data);
        finish(bytes[0]===0x69&&bytes[1]===1?'ok':'bad-response');
      });
      socket.addEventListener('close',e=>finish('closed-'+e.code));
      socket.addEventListener('error',()=>finish('error'));
    });
  }catch(err){return err.message;}
}
// Keep the offline build intact. Only the HTTP launcher shares this
// content-addressed, already gzipped client across UI releases.
let client;
function splitClient(html){
  const tag=/<script type="application\/octet-stream" id="eaglercraftXClientBundle">data:application\/octet-stream;base64,([^<]+)<\/script>/;
  const match=tag.exec(html);
  if(!match)throw Error('Missing signed bundle');
  const raw=Buffer.from(match[1],'base64');
  if(raw[0]!==31 || raw[1]!==139 || raw.toString('base64')!==match[1])throw Error('Invalid bundle');
  const hash=createHash('sha256').update(raw).digest();
  const url='/play/client-'+hash.toString('hex')+'.bin';
  client={url,raw,etag:'"'+hash.toString('hex')+'"'};
  html=html.replace(tag,'');
  const loader=terrainLoader(hash.toString('hex'));
  if(loader)html=html.replace('gameScriptURL = URL.createObjectURL(',
    original=>loader+'\n      '+original).replace('LINK BASE <b>GAMES</b>','LINK BASE <b>GAMES</b> · 地形軽量版');
  const start=html.indexOf('    window.eaglercraftXClientBundle = readPayload(');
  const end=html.indexOf('    if (bytes.length < 2',start);
  if(start<0||end<0)throw Error('Unexpected client loader');
  return html.slice(0,start)+`
    setStage("downloading","ゲームデータを読み込み中…");
    const response=await fetch("${url}",{cache:"force-cache",integrity:"sha256-${hash.toString('base64')}"});
    if(!response.ok)throw Error("ゲームデータを取得できませんでした。再読み込みしてください。");
    const payload=await response.blob();
    setStage("decompressing","ゲームデータを展開中…");
    // The client's signature check and offline export expect the original data URL.
    const [buffer,bundle]=await Promise.all([payload.arrayBuffer(),new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(payload);
    })]);
    window.eaglercraftXClientBundle=bundle;
    const bytes=new Uint8Array(buffer);
`+html.slice(end);
}
function page(path) {
  let html=readFileSync(path,'utf8');
  if(path==='dist/play/index.html')html=splitClient(html);
  if(path==='dist/index.html') html=html.replace('WebSocket接続前','HTTPS中継接続前').replace('WebSocket接続済・応答待ち','HTTPS中継接続済・応答待ち');
  const raw=Buffer.from(html.replace(/<head(?:\s[^>]*)?>/i, h=>h+'<script>('+relayClient.toString()+')();</script>'));
  const digest = createHash('sha256').update(raw).digest('hex');
  return {raw, gzip:gzipSync(raw, {level: 9}), etag:'W/"' + digest + '"'};
}
const files = new Map([['/',page('dist/index.html')], ['/play/',page('dist/play/index.html')]]);
const checks = {local:'pending', public:'pending', httpLocal:'pending', httpPublic:'pending', browserLocal:'pending', browserPublic:'pending'};
function probe(url) {
  return new Promise(resolve => {
    let client, finished = false;
    const timer = setTimeout(() => finish('timeout'), 12000);
    function finish(result) {
      if (finished) return;
      finished = true; clearTimeout(timer);
      client?.terminate();
      resolve(result);
    }
    try {
      client = new WebSocket(url, {origin, handshakeTimeout:10000});
      client.on('open', () => client.send(Buffer.from([0,3,1,0])));
      client.on('message', data => finish(data[0] === 0x69 && data[1] === 1 ? 'ok' : 'bad-response'));
      client.on('error', err => finish(err.code || err.message));
      client.on('close', code => finish('closed-' + code));
    } catch (err) { finish(err.message); }
  });
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (onlineHandler(presence,origin,req,res,path)) return;
  if (httpRelay(req,res,path)) return;
  if (path === '/relay-health') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ok:true, protocol:1, path:'/relay/', sockets:lobby.sockets.size, checks}));
  }
  if (path === '/play') return res.writeHead(308, {Location:'/play/'}).end();
  if(path===client.url && (req.method==='GET'||req.method==='HEAD')){
    res.setHeader('Cache-Control','public, max-age=31536000, immutable');
    res.setHeader('Content-Type','application/octet-stream');
    res.setHeader('ETag',client.etag);
    if(req.headers['if-none-match']===client.etag)return res.writeHead(304).end();
    res.setHeader('Content-Length',client.raw.length);
    return res.end(req.method==='HEAD'?undefined:client.raw);
  }
  if (!files.has(path) || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  const file = files.get(path);
  res.setHeader('ETag', file.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Cache-Control', 'public, no-cache');
  if (req.headers['if-none-match'] === file.etag) return res.writeHead(304).end();
  const gzip = (req.headers['accept-encoding'] || '').split(',').some(s => s.trim() === 'gzip');
  const body = gzip ? file.gzip : file.raw;
  if (gzip) res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.end(req.method === 'HEAD' ? undefined : body);
});
const presence = new OnlinePresence();
const lobby = new Lobby((socket,room)=>presence.authorize(socket.presenceId,room,lobby.sockets.get(socket)?.role==='host'));
const httpRelay = makeHttpRelay(lobby,origin);
const ws = new WebSocketServer({noServer:true, maxPayload:65552, perMessageDeflate:false});
server.on('upgrade', (req, socket, head) => {
  const path = req.url.split('?')[0];
  if (!['/relay', '/relay/'].includes(path) || lobby.sockets.size >= 192 ||
      (req.headers.origin !== origin &&
       (onRender || req.headers.origin !== 'https://hibiki-eaglercraftx-18.onrender.com'))) {
    console.warn('Relay upgrade rejected', path, req.headers.origin === origin ? 'same-origin' : 'origin-mismatch');
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  ws.handleUpgrade(req, socket, head, client => {
    lobby.attach(client, {role:'new', until:Date.now() + 8000,
      nativeOnly:req.headers.origin !== origin});
    console.info('Relay upgrade accepted');
    client.on('message', (buf, binary) => {
      if (lobby.sockets.get(client)?.role === 'new') console.info('Relay hello', binary ? buf[0] : 'text', binary ? buf[1] : '', buf.length);
      try { lobby.receive(client, binary ? buf : ''); }
      catch (err) { console.error('Relay protocol failure', err.name); client.close(1011, 'Protocol failure'); }
    });
    client.on('close', () => lobby.remove(client));
    client.on('error', () => lobby.remove(client));
    client.on('pong', () => { client.awaitingPong = false; });
  });
});
setInterval(() => {
  for (const client of ws.clients) {
    if (client.awaitingPong) client.terminate();
    else if (client.readyState === 1) {
      client.awaitingPong = true;
      client.ping();
    }
  }
}, 30000).unref();
server.listen(port, host, async () => {
  console.log('Hibiki Relay', origin);
  checks.local = await probe('ws://127.0.0.1:' + port + '/relay/');
  console.log('Relay local self-test:', checks.local);
  checks.httpLocal = await probeHttp('http://127.0.0.1:'+port);
  console.log('Relay HTTP local self-test:', checks.httpLocal);
  checks.browserLocal=await probeBrowser('http://127.0.0.1:'+port);
  console.log('Relay browser-adapter local self-test:',checks.browserLocal);
  if (onRender) {
    // The old instance can still serve the public hostname until the deploy is live.
    for(let attempt=0;attempt<3;attempt++){
      await new Promise(resolve=>setTimeout(resolve,5000));
      checks.httpPublic=await probeHttp(origin);
      console.log('Relay HTTP public self-test:',checks.httpPublic);
      if(checks.httpPublic.startsWith('ok'))break;
    }
    checks.browserPublic=await probeBrowser(origin);
    console.log('Relay browser-adapter public self-test:',checks.browserPublic);
    checks.public = await probe(origin.replace(/^http/, 'ws') + '/relay/');
    console.log('Relay public self-test:', checks.public);
  }
});
