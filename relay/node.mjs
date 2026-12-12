import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {WebSocketServer} from 'ws';
import {Lobby} from './protocol.mjs';

const port = Number(process.env.PORT || 8111);
const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + port).origin;
const files = new Map([['/', 'dist/index.html'], ['/play/', 'dist/play/index.html']]);
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/play') return res.writeHead(308, {Location:'/play/'}).end();
  if (!files.has(path) || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  const file = createReadStream(files.get(path));
  file.on('error', () => res.writeHead(500).end());
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  file.pipe(res);
});
const lobby = new Lobby();
const ws = new WebSocketServer({noServer:true, maxPayload:65552, perMessageDeflate:false});
server.on('upgrade', (req, socket, head) => {
  if (!['/relay', '/relay/'].includes(req.url) || lobby.sockets.size >= 192 ||
      ![origin, 'https://hibiki-eaglercraftx-18.onrender.com'].includes(req.headers.origin)) {
    return socket.destroy();
  }
  ws.handleUpgrade(req, socket, head, client => {
    lobby.attach(client, {role:'new', until:Date.now() + 8000,
      nativeOnly:req.headers.origin !== origin});
    client.on('message', (buf, binary) => lobby.receive(client, binary ? buf : ''));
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
// For internet use put a TLS reverse proxy on the same machine.
server.listen(port, '127.0.0.1', () => console.log('Hibiki Relay', origin));
