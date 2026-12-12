import test from 'node:test';
import assert from 'node:assert/strict';
import {Lobby} from '../relay/protocol.mjs';

function setup(t) {
  const lobby = new Lobby();
  t.after(() => { for (const s of lobby.sockets.keys()) lobby.remove(s); });
  function open() {
    const socket = {
      readyState:1, out:[],
      send(data) { this.out.push([...data]); },
      close() { this.readyState = 3; lobby.remove(this); },
      push(...data) { lobby.receive(this, Uint8Array.from(data)); },
      hello(mode, str = '') { this.push(0,mode,1,str.length,...Buffer.from(str)); return this; }
    };
    lobby.attach(socket);
    return socket;
  }
  return open;
}
const value = frame => String.fromCharCode(...frame.slice(4));
const field = str => [str.length,...Buffer.from(str)];
const signal = (id, msg) => [...field(id),0,msg.length,...Buffer.from(msg)];
test('ping, private listing and malformed handshake', t => {
  const open = setup(t);
  assert.deepEqual(open().hello(3).out[0].slice(0,2),[105,1]);
  open().hello(1,'Example;0');
  assert.deepEqual(open().hello(4).out,[[7,0]]);
  const bad = open();
  bad.push(0,1,1,8);
  assert.equal(bad.out[0][0],255);
});
test('12 pending guests, distinct IDs, room expiry, stale code rejection', t => {
  const open = setup(t);
  const host = open().hello(1);
  const code = value(host.out[0]);
  assert.match(code,/^[A-Z2-9]{7}$/);
  const guests = Array.from({length:12}, () => open().hello(2,code.toLowerCase()));
  assert.equal(new Set(guests.map(s=>value(s.out[0]))).size,12);
  assert.equal(open().hello(2,code).out[0][0],255);
  guests[0].close();
  assert.equal(open().hello(2,code).out[0][0],0);
  host.close();
  assert.ok(guests.every(s => s.readyState === 3));
  assert.deepEqual(open().hello(2,code).out[0].slice(0,2),[255,5]);
});
test('a paired fallback survives signaling close, tickets cannot be replayed', t => {
  const open = setup(t);
  const host = open().hello(1);
  const other = open().hello(1);
  const guest = open().hello(2,value(host.out[0]));
  const id = value(guest.out[0]);
  const sdp = type => JSON.stringify({type,sdp:'v=0\r\n'});
  guest.push(4,...signal('',sdp('offer')));
  other.push(4,...signal(id,sdp('answer')));
  assert.equal(guest.out.length,2);
  host.push(4,...signal(id,sdp('answer')));
  const ticket = s => Buffer.from(s.out.at(-1)).toString().match(/x-hibiki-route:([A-Z2-9]{32})/)[1];
  const a = ticket(host), b = ticket(guest);
  assert.notEqual(a,b);
  guest.push(3,...signal('','[]'));
  host.push(3,...signal(id,'[]'));
  const left = open(), right = open(), duplicate = open();
  left.push(8,...Buffer.from(a));
  duplicate.push(8,...Buffer.from(a));
  assert.equal(duplicate.readyState,3);
  right.push(8,...Buffer.from(b));
  assert.deepEqual(right.out,[[9]]);
  guest.push(5,...field(id));
  assert.equal(host.out.at(-1)[0],5);
  left.push(1,2,3);
  assert.deepEqual(right.out.at(-1),[1,2,3]);
  right.close();
  assert.equal(left.readyState,3);
});
