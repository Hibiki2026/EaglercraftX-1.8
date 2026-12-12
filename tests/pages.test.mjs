import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/relay.js';

const makeRequest = (path, headers) => new Request('https://worlds.example' + path, { headers });
const headers = { Origin:'https://worlds.example', Upgrade:'websocket' };

test('only a same-origin WebSocket may enter the game relay', () => {
  const status = (path, h) => onRequest({request:makeRequest(path,h)}).status;
  assert.equal(status('/relay/', {}), 426);
  assert.equal(status('/relay/', {Upgrade:'websocket'}), 403);
  assert.equal(status('/relay', {...headers, Origin:'https://elsewhere.example'}), 403);
  assert.equal(status('/relay/extra', headers), 404);
});

test('Pages binds the existing game lobby and keeps the request origin', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
  assert.deepEqual(config.durable_objects.bindings, [
    {name:'RELAY',class_name:'Relay',script_name:'hibiki-worlds'}
  ]);
  const env = { RELAY: {
    idFromName: name => { assert.equal(name, 'shared-worlds'); return 42; },
    get: id => { assert.equal(id,42); return { fetch: req => req }; }
  }};
  for (const path of ['/relay','/relay/']) {
    const request = makeRequest(path,headers);
    assert.equal(onRequest({request,env}),request);
  }
});
