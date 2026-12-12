import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {WebSocketServer} from 'ws';
import {Lobby} from './protocol.mjs';

const port = Number(process.env.PORT || 8111);
const onRender = process.env.RENDER === 'true';
const host = onRender ? '0.0.0.0' : '127.0.0.1';
const origin = new URL(process.env.PUBLIC_ORIGIN || (onRender
  ? process.env.RENDER_EXTERNAL_URL : 'http://127.0.0.1:' + port)).origin;
// Keep only the two public HTML pages in memory. Revalidate the large
// game on each launch without retransmitting it when it hasn't changed.
function page(path) {
  const raw = readFileSync(path);
  const digest = createHash('sha256').update(raw).digest('hex');
  return {raw, gzip:gzipSync(raw, {level: 2}), etag:'W/"' + digest + '"'};
}
const files = new Map([['/',page('dist/index.html')], ['/play/',page('dist/play/index.html')]]);
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/play') return res.writeHead(308, {Location:'/play/'}).end();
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
const lobby = new Lobby();
const ws = new WebSocketServer({noServer:true, maxPayload:65552, perMessageDeflate:false});
server.on('upgrade', (req, socket, head) => {
  if (!['/relay', '/relay/'].includes(req.url) || lobby.sockets.size >= 192 ||
      (req.headers.origin !== origin &&
       (onRender || req.headers.origin !== 'https://hibiki-eaglercraftx-18.onrender.com'))) {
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
server.listen(port, host, () => console.log('Hibiki Relay', origin));
