// Used only by /play/ on the dedicated server. Leave voice chat, the feature
// probe, other relays and normal multiplayer server connections alone.
(() => {
  const NativePeer = window.RTCPeerConnection;
  if (!NativePeer) return;
  const route = /a=x-hibiki-route:([A-Z2-9]{32})\r?\n/;
  const emit = (target, event, fields = {}) => target.dispatchEvent(Object.assign(new Event(event), fields));

  class GameChannel extends EventTarget {
    constructor(peer) {
      super();
      this.peer = peer;
      this.label = 'lan';
      this.binaryType = 'arraybuffer';
      this.readyState = 'connecting';
    }
    send(data) { this.peer.link.send(data); }
    close() { this.peer.close(); }
  }

  // Use an ordinary ordered RTCDataChannel when possible. Only the joining
  // browser selects the transport, so the two sides can never choose differently.
  class GamePeer extends EventTarget {
    constructor(pc) {
      super();
      this.pc = pc;
      this.channel = new GameChannel(this);
      this.connectionState = this.iceConnectionState = 'new';
      pc.addEventListener('icecandidate', e => {
        if (!e.candidate?.candidate || this.ended) return;
        this.hasCandidate = true;
        emit(this, 'icecandidate', {candidate:e.candidate});
      });
      pc.addEventListener('datachannel', e => {
        const dc = e.channel;
        dc.binaryType = 'arraybuffer';
        if (!this.ticket) return this.select(dc);
        // Consume the guest's transport selection byte before game data.
        dc.addEventListener('message', e => {
          if (e.data.byteLength === 1 && new Uint8Array(e.data)[0] === 9) this.select(dc);
        }, {once:true});
      });
      pc.addEventListener('connectionstatechange', () => {
        if (this.link && this.link !== this.pipe && pc.connectionState === 'failed') this.close();
      });
    }
    createDataChannel(label) {
      this.joining = true;
      const dc = this.pc.createDataChannel(label);
      dc.binaryType = 'arraybuffer';
      dc.addEventListener('open', () => {
        if (this.pipe || this.ended) return;
        if (this.ticket) dc.send(Uint8Array.of(9));
        this.select(dc);
      });
      return this.channel;
    }
    createOffer() { return this.pc.createOffer(); }
    createAnswer() { return this.pc.createAnswer(); }
    async setLocalDescription(value) {
      await this.pc.setLocalDescription(value);
      // The client waits for at least one ICE event even if the network offers
      // no candidates. Send the end-of-candidates marker on such networks.
      this.gatherTimer = setTimeout(() => {
        if (!this.hasCandidate && !this.ended) {
          emit(this, 'icecandidate', {candidate:{candidate:'', sdpMLineIndex:0}});
        }
      }, 600);
    }
    setRemoteDescription(value) {
      const match = value.sdp.match(route);
      if (match) this.ticket = match[1];
      return this.pc.setRemoteDescription({type:value.type, sdp:value.sdp.replace(route, '')});
    }
    addIceCandidate(value) {
      if (!this.waiting && this.ticket && !this.link && !this.ended) {
        const canTryDirect = this.hasCandidate && value.candidate;
        const delay = canTryDirect ? (this.joining ? 1800 : 1400) : 280;
        this.waiting = setTimeout(() => this.backup(), delay);
      }
      return value.candidate ? this.pc.addIceCandidate(value).catch(() => {}) : Promise.resolve();
    }
    backup() {
      if (this.link || this.ended) return;
      const ws = this.pipe = new WebSocket(window.eaglercraftXOptsHints.relays[0].addr);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => ws.send(Uint8Array.from([8, ...new TextEncoder().encode(this.ticket)]));
      ws.onmessage = e => {
        if (e.data.byteLength !== 1 || new Uint8Array(e.data)[0] !== 9) return ws.close();
        ws.onmessage = null;
        this.select(ws);
      };
      ws.onclose = () => { if (!this.link && this.joining) this.close(); };
    }
    select(link) {
      if (this.link || this.ended) return;
      clearTimeout(this.waiting);
      this.link = link;
      if (link === this.pipe) this.pc.close();
      else this.pipe?.close();
      this.connectionState = this.iceConnectionState = 'connected';
      this.channel.readyState = 'open';
      if(this.joining && this.ticket && typeof window.dispatchEvent==='function')
        window.dispatchEvent(new CustomEvent('lb-online-link',{detail:{link:this,active:true}}));
      link.addEventListener('message', e => this.channel.dispatchEvent(new MessageEvent('message', {data:e.data})));
      link.addEventListener('close', () => this.close());
      if (this.joining) emit(this.channel, 'open');
      else emit(this, 'datachannel', {channel:this.channel});
      emit(this, 'connectionstatechange');
      console.info('Hibiki Relay', link === this.pipe ? 'WebSocket' : 'WebRTC');
    }
    close() {
      if (this.ended) return;
      this.ended = true;
      clearTimeout(this.gatherTimer);
      clearTimeout(this.waiting);
      this.pc.close();
      this.pipe?.close();
      this.channel.readyState = this.connectionState = this.iceConnectionState = 'closed';
      if(this.joining && this.ticket && this.link && typeof window.dispatchEvent==='function')
        window.dispatchEvent(new CustomEvent('lb-online-link',{detail:{link:this,active:false}}));
      emit(this.channel, 'close');
      emit(this, 'connectionstatechange');
    }
  }

  window.RTCPeerConnection = new Proxy(NativePeer, {
    construct(target, args) {
      const pc = Reflect.construct(target, args);
      const servers = args[0]?.iceServers || [];
      const isRelay = servers.length === 1 && String(servers[0].urls || servers[0].url) === 'stun:stun.cloudflare.com:3478';
      return isRelay ? new GamePeer(pc) : pc;
    }
  });
})();
