import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext, Script} from 'node:vm';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {inputScript, screenChanged, installTouchFilter, onlineMenuDetails} from '../relay/game-input.mjs';

test('the screen callback runs only on the supported client at its screen-change boundary',async () => {
  const page = readFileSync('index.html','utf8');
  const bundle = page.match(/id="eaglercraftXClientBundle">[^,]+,([^<]+)/);
  const bytes = gunzipSync(Buffer.from(bundle[1],'base64'));
  assert.equal(bytes.indexOf('function Gv6('),639805);
  assert.equal(bytes.indexOf('l=HGf.bFB;b=a.gG;'),642971);
  assert.equal(inputScript('id="eaglercraftXClientBundle">data:,AQ==<'),'scriptBlob');
  const code = inputScript(page);
  assert.match(code,/screenChanged/);
  const blob = runInNewContext(code,{Blob,scriptBlob:new Blob([bytes])});
  const text = await blob.slice(0,680000).text();
  new Script(text.slice(text.indexOf('function Gv6('),text.indexOf('function EOD(')));
});

test('online count goes into the actual multiplayer button, not other buttons',()=>{
  class JString{constructor(s){this.s=s;}}
  const env={$rt_str:s=>new JString(s),$rt_ustr:v=>v.s};
  const detect=runInNewContext('('+onlineMenuDetails+')',env);
  const button=s=>({x:1,y:2,width:200,height:20,id:1,text:new JString(s)});
  const single=button('シングルプレイ'),multi=button('マルチプレイ');
  const screen={buttons:{javaArray:{data:[single,multi,null]}}},client={gG:screen};
  const menu=detect(screen,client);
  assert.equal(menu.kind,'title');
  assert.equal(menu.setCount(27),true);assert.equal(multi.text.s,'マルチプレイ（オンライン 27人）');
  assert.equal(single.text.s,'シングルプレイ');
  assert.equal(detect(screen,client).setCount(28),true);assert.equal(multi.text.s,'マルチプレイ（オンライン 28人）');
  assert.equal(menu.setCount(null),true);assert.equal(multi.text.s,'マルチプレイ');
  client.gG={};assert.equal(menu.setCount(30),false);
  const choice={buttons:{data:[button('サーバーを追加'),button('キャンセル')]}};
  assert.equal(detect(choice,{gG:choice}).kind,'multiplayer');
  assert.equal(detect({buttons:{data:[button('設定')] }},{}),null);
});

function game() {
  const events = new EventTarget(), input = new EventTarget(), send = {}, close = {};
  const bar = {querySelector:q=>q==='input'?input:send,lastElementChild:close,addEventListener(){}};
  input.focus = input.blur = () => {};
  input.setSelectionRange = i => { input.selectionStart=i; };
  const open = new EventTarget();
  const document = {body:{append(){}},head:{append(){}},
    createElement:type=>type==='div'?bar:type==='button'?open:{}};
  const keys = [];
  events.addEventListener('keydown',e=>keys.push(e.key));
  class GuiChat { zV = {e2:'',DV:100}; }
  class Container {}
  class Inventory extends Container {}
  class TextField {}
  class Key extends Event { constructor(type,options){super(type);this.key=options.key;} }
  const client = {dv:null,bP:null,gG:null};
  let time=100;
  const env={window:events,document,navigator:{maxTouchPoints:1},location:{search:''},
    performance:{now:()=>time},URLSearchParams,CustomEvent,KeyboardEvent:Key,
    Of:GuiChat,AYQ:Inventory,NS:Container,I3:TextField,K2O:null,FKM:(_,pad,on)=>on,$rt_str:String,$rt_ustr:String,
    $rt_startThread:run=>run(),Gv6:(c,s)=>{c.gG=s;},
    setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){}};
  runInNewContext(readFileSync('relay/chat-input.js','utf8'),env);
  runInNewContext('('+installTouchFilter+')()',env);
  const touchEnabled=()=>env.FKM({}, {ceB:client},1);
  const change = runInNewContext('('+screenChanged+')',env);
  const views = [];
  events.addEventListener('lb-game-view',e=>views.push(e.detail));
  const view = screen=>{client.gG=screen;change(client);return views.at(-1);};
  const type = value=>{input.value=value;input.selectionStart=value.length;input.oninput({});};
  const enter = (extra={})=>input.onkeydown({key:'Enter',preventDefault(){},...extra});
  return {client,view,touchEnabled,form:{text:new TextField()},open,bar,input,keys,send,close,type,enter,advance:()=>{time+=150;},
    inventory:new Inventory(),chat:new GuiChat()};
}

test('no touch controls without player and world, during chat or after leaving',()=>{
  const g = game();
  assert.equal(g.view(null).view,'menu');
  g.client.dv={};
  assert.equal(g.view(null).view,'menu');
  g.client.bP={};
  assert.equal(g.view(null).view,'play');
  assert.equal(g.open.hidden,false);
  assert.equal(g.touchEnabled(),1);
  g.view({});
  assert.equal(g.touchEnabled(),0);
  g.view(g.form);
  assert.equal(g.touchEnabled(),1);
  assert.equal(g.view(g.inventory).view,'inventory');
  assert.equal(g.touchEnabled(),1);
  assert.equal(g.open.hidden,true);
  assert.equal(g.view(g.chat).view,'chat');
  assert.equal(g.touchEnabled(),0);
  assert.equal(g.open.hidden,true);
  g.type('送らない');
  g.view({});
  assert.equal(g.bar.hidden,true);
  assert.equal(g.open.hidden,true);
  assert.equal(g.input.value,'');
  assert.deepEqual(g.keys,[]);
});

test('IME confirmation cannot submit; the next Enter submits only once',()=>{
  const g=game();
  g.client.dv=g.client.bP={};
  const {chat} = g.view(g.chat);
  g.input.dispatchEvent(new Event('compositionstart'));
  g.type('にほんご');
  g.enter();
  assert.equal(chat.read(),'');
  g.type('日本語');
  g.input.dispatchEvent(new Event('compositionend'));
  g.enter();
  assert.deepEqual(g.keys,[]);
  assert.equal(chat.read(),'日本語');
  g.advance();
  g.enter({keyCode:229});
  g.enter({isComposing:true});
  assert.deepEqual(g.keys,[]);
  g.chat.zV={e2:'',DV:100};
  assert.equal(chat.read(),'日本語');
  g.enter();
  g.send.onclick();
  assert.deepEqual(g.keys,['Enter']);
  g.view(null);
  assert.equal(chat.write('古い画面',0),false);
});

test('slash prefix, character restrictions and cancellation use the live field',()=>{
  const g=game();
  g.client.dv=g.client.bP={};
  g.chat.zV.e2='/';
  const {chat}=g.view(g.chat);
  assert.equal(g.input.value,'/');
  g.type('/say こんにちは\n§\x00');
  assert.equal(chat.read(),'/say こんにちは');
  g.type('あ'.repeat(99)+'😀');
  assert.equal(chat.read(),'あ'.repeat(99));
  g.close.onclick();
  assert.equal(chat.read(),null);
  assert.deepEqual(g.keys,[]);
  const bag = g.view(g.inventory);
  g.view({});
  bag.close();
  assert.ok(g.client.gG);
  g.view(g.inventory).close();
  assert.equal(g.client.gG,null);
  assert.deepEqual(g.keys,[]);
});
