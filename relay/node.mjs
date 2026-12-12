import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {WebSocket, WebSocketServer} from 'ws';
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
const checks = {local:'pending', public:'pending'};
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
  if (path === '/relay-health') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ok:true, protocol:1, path:'/relay/', sockets:lobby.sockets.size, checks}));
  }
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
  if (onRender) {
    checks.public = await probe(origin.replace(/^http/, 'ws') + '/relay/');
    console.log('Relay public self-test:', checks.public);
  }
});
