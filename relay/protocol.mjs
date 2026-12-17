// Binary protocol v1 for shared worlds.
// SDP, world names, IP addresses and game data are never persisted.
// When direct WebRTC fails the two peers may use separate, single-use tickets
// for a paired, same-origin WebSocket. Never permit arbitrary destinations.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomId(length) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), n => alphabet[n & 31]).join('');
}
function short(text) {
  return [text.length, ...new TextEncoder().encode(text)];
}
function long(text) {
  return [text.length >> 8, text.length & 255, ...new TextEncoder().encode(text)];
}
const ice = Uint8Array.from([1, 0, 1, 83, ...long('stun:stun.cloudflare.com:3478'), 0, 0]);
const pong = Uint8Array.from([0x69, 1, ...short('Hibiki Relay 1'), ...short('Shared Worlds')]);
const readText = bytes => String.fromCharCode(...bytes);
const send = (socket, bytes) => socket.send(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
const invalid = socket => reject(socket, 2, 'Invalid packet');
function reject(socket, code, message) {
  send(socket, [255, code, ...long(message)]);
  socket.close(1000, 'Rejected');
}
function signal(type, id, payload) {
  const head = [type, ...short(id)];
  const result = new Uint8Array(head.length + payload.length);
  result.set(head);
  result.set(payload, head.length);
  return result;
}

function withTicket(payload, ticket) {
  const desc = JSON.parse(new TextDecoder().decode(payload.subarray(2)));
  if (!['offer', 'answer'].includes(desc.type) || typeof desc.sdp !== 'string' ||
      desc.sdp.includes('a=x-hibiki-route:')) throw Error('Bad SDP');
  desc.sdp += 'a=x-hibiki-route:' + ticket + '\r\n';
  const json = new TextEncoder().encode(JSON.stringify(desc));
  if (json.length > 65535) throw Error('Long SDP');
  return Uint8Array.from([json.length >> 8, json.length & 255, ...json]);
}

// Socket metadata is small enough for the Workers hibernation API. Node uses
// the same state machine and drops all state when the process exits.
export class Lobby {
  constructor(onOnline = () => {}) {
    this.sockets = new Map();
    this.timers = new Map();
    this.onOnline = onOnline;
  }
  attach(socket, state = {role:'new', until:Date.now() + 8000}) {
    this.sockets.set(socket, state);
    socket.serializeAttachment?.(state);
    clearTimeout(this.timers.get(socket));
    this.timers.delete(socket);
    if (state.until) {
      const timeout = setTimeout(() => {
        this.remove(socket);
        socket.close(1000, 'Timed out');
      }, Math.max(0, state.until - Date.now()));
      this.timers.set(socket, timeout);
    }
  }
  find(role, code, id) {
    for (const [s, peer] of this.sockets) {
      if (s.readyState === 1 && peer.role === role && peer.code === code && peer.id === id) return s;
    }
  }
  remove(socket) {
    const state = this.sockets.get(socket);
    if (!state) return;
    this.sockets.delete(socket);
    clearTimeout(this.timers.get(socket));
    this.timers.delete(socket);
    if (state.role === 'pipe') {
      const partner = this.find('pipe', state.code, 1 - state.id);
      if (partner) partner.close(1000, 'Peer disconnected');
    } else if (state.role === 'host') {
      for (const [guest, peer] of this.sockets) {
        if (peer.role === 'guest' && peer.code === state.code) {
          this.remove(guest);
          if (guest.readyState === 1) reject(guest, 6, 'Host disconnected');
        }
      }
    } else if (state.role === 'guest') {
      const host = this.find('host', state.code);
      if (host) send(host, [6, ...short(state.id)]);
    }
  }
  pair(socket, ticket) {
    for (const [signaling, peer] of this.sockets) {
      if (peer.role !== 'guest' || !peer.tickets || peer.step < 3) continue;
      const side = peer.tickets.indexOf(ticket);
      if (side === -1) continue;
      peer.tickets[side] = null;
      signaling.serializeAttachment?.(peer);
      const state = {role:'pipe', code:peer.pair, id:side};
      const other = this.find('pipe', peer.pair, 1 - side);
      if (!other) return this.attach(socket, {...state, until:Date.now() + 8000});
      this.attach(socket, state);
      this.attach(other, {...state, id:1 - side});
      send(other, [9]);
      return send(socket, [9]);
    }
    return reject(socket, 5, 'Expired ticket');
  }
  hello(socket, data) {
    if (data.length === 33 && data[0] === 8) return this.pair(socket, readText(data.subarray(1)));
    const nativeOnly = this.sockets.get(socket).nativeOnly;
    if (data.length < 4 || data[0] !== 0 || data.length !== 4 + data[3]) return invalid(socket);
    if (data[2] !== 1) return reject(socket, 1, 'Relay protocol 1 required');
    const type = data[1];
    if (type === 3 || type === 4) {
      // Never enumerate private rooms on shared networks.
      send(socket, type === 3 ? pong : [7, 0]);
      return socket.close(1000, 'OK');
    }
    if (type === 1) {
      let code;
      do { code = randomId(7); } while (this.find('host', code));
      this.attach(socket, {role:'host', code, nativeOnly});
      this.onOnline(socket,code);
      send(socket, [0, 1, 1, ...short(code)]);
      return send(socket, ice);
    }
    if (type !== 2) return invalid(socket);
    const code = readText(data.subarray(4)).trim().toUpperCase();
    const host = this.find('host', code);
    if (!host) return reject(socket, 5, 'Unknown or expired code');
    let count = 0;
    for (const peer of this.sockets.values()) {
      if (peer.role === 'guest' && peer.code === code) count++;
    }
    if (count >= 12) return reject(socket, 3, 'Retry in a moment');
    let id;
    do { id = randomId(12); } while (this.find('guest', code, id));
    const backup = nativeOnly || this.sockets.get(host).nativeOnly ? {} :
      {tickets:[randomId(32), randomId(32)], pair:randomId(24)};
    this.attach(socket, {role:'guest', code, id, step:0, until:Date.now() + 35000, ...backup});
    send(socket, [0, 2, 1, ...short(id)]);
    send(socket, ice);
    send(host, [2, ...short(id)]);
  }
  receive(socket, message) {
    const state = this.sockets.get(socket);
    if (!state || socket.readyState !== 1) return;
    if (typeof message === 'string' || message.byteLength > 65552) return invalid(socket);
    if (state.role === 'pipe') {
      const other = this.find('pipe', state.code, 1 - state.id);
      if (state.until || !other || other.bufferedAmount > 4194304) return socket.close(1000, 'Unavailable');
      other.send(message);
      return;
    }
    const data = new Uint8Array(message);
    if (state.role === 'new') return this.hello(socket, data);
    if (state.role === 'done') return;
    const [type, size] = data;
    if (data.length < 2 || size > 12 || size + 2 > data.length) return invalid(socket);
    const id = readText(data.subarray(2, size + 2));
    const hostSide = state.role === 'host';
    const host = hostSide ? socket : this.find('host', state.code);
    const guest = hostSide ? this.find('guest', state.code, id) : socket;
    if (!host) return reject(socket, 6, 'Host disconnected');
    if (!guest) return; // A late response to a guest who already left.
    const peer = this.sockets.get(guest);
    if (!hostSide && id && id !== peer.id) return invalid(socket);
    let payload = data.subarray(2 + size);
    if (!hostSide && (type === 5 || type === 6)) {
      if (payload.length || (type === 5 && peer.step !== 4)) return invalid(socket);
      if(type===5)this.onOnline(guest,peer.code);
      send(host, [type, ...short(peer.id)]);
      this.attach(guest, {role:'done'});
      return guest.close(1000, 'Finished');
    }
    // v1 sends guest SDP, host SDP, guest ICE, host ICE, then the result.
    // The relay supplies the peer ID, even when the guest leaves it blank.
    if (peer.step >= 4 || hostSide !== Boolean(peer.step & 1) ||
        type !== (peer.step < 2 ? 4 : 3) || payload.length < 3 ||
        (payload[0] << 8 | payload[1]) !== payload.length - 2) return invalid(socket);
    if (type === 4 && peer.tickets) {
      try { payload = withTicket(payload, peer.tickets[peer.step]); }
      catch { return invalid(socket); }
    }
    peer.step++;
    guest.serializeAttachment?.(peer);
    send(hostSide ? guest : host, signal(type, peer.id, payload));
  }
}
