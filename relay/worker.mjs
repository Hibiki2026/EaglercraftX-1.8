import { DurableObject } from 'cloudflare:workers';
import { Lobby } from './protocol.mjs';

export class Relay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.lobby = new Lobby();
    for (const ws of ctx.getWebSockets()) {
      const state = ws.deserializeAttachment();
      if (state && ws.readyState === 1) this.lobby.attach(ws, state);
    }
  }
  fetch(request) {
    if (this.lobby.sockets.size >= 192) return new Response('Busy', {status:503});
    const [client, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket);
    this.lobby.attach(socket, {role:'new', until:Date.now() + 8000,
      nativeOnly:request.headers.get('Origin') !== new URL(request.url).origin});
    return new Response(null, {status:101, webSocket:client});
  }
  webSocketMessage(socket, message) {
    this.lobby.receive(socket, message);
  }
  webSocketClose(socket) {
    this.lobby.remove(socket);
    socket.close();
  }
  webSocketError(socket) {
    this.lobby.remove(socket);
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/relay' && url.pathname !== '/relay/') return new Response('Not found', {status:404});
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', {status:426});
    const origin = request.headers.get('Origin');
    if (origin !== url.origin && origin !== 'https://hibiki-eaglercraftx-18.onrender.com') {
      return new Response('Origin not allowed', {status:403});
    }
    return env.RELAY.get(env.RELAY.idFromName('shared-worlds'), {locationHint:'apac'}).fetch(request);
  }
};
