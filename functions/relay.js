// Only the shared-world WebSocket uses Pages Functions. The game and launcher
// are served as static files. The room registry lives in the existing Worker.
export function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.pathname !== '/relay' && url.pathname !== '/relay/') {
    return new Response('Not found', { status: 404 });
  }
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('WebSocket required', { status: 426 });
  }
  if (request.headers.get('Origin') !== url.origin) {
    return new Response('Origin not allowed', { status: 403 });
  }
  const id = env.RELAY.idFromName('shared-worlds');
  return env.RELAY.get(id, { locationHint: 'apac' }).fetch(request);
}
