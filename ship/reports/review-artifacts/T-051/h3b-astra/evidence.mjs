// From repository root with Node 24. No Docker. Exercise actual check functions with controlled observations.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import { findMarks } from '../../projects/yaarian/scripts/server-logs-search.ts';

const text = readFileSync('projects/yaarian/scripts/try-front-door.ts', 'utf8');
function section(start, end) {
  const a = text.indexOf(start), b = text.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return stripTypeScriptTypes(text.slice(a, b));
}
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
async function run(code, args) {
  const results = [];
  const check = async (name, action) => {
    const [ok, detail] = await action();
    console.log(ok ? 'ok' : 'FAIL', name, detail);
    results.push(ok);
  };
  await new AsyncFunction('check', ...Object.keys(args), code)(check, ...Object.values(args));
  assert.ok(results.length > 0);
  assert.ok(results.includes(false), 'the planted fault must fail a check');
}

for (const lost of [1, 2]) {
  test('F-T-051-1265 missing Docker log ' + lost, async () => {
    let count = 0;
    const code = section('const logs:', 'type Reply') + section('async function doorLogs', 'async function tryDoor') +
      'await keepLog(); await doorLogs();';
    await run(code, {
      doorSet: async () => ({out:'door-id',code:0}),
      exec: async () => ++count === lost ? {out:'log read failed', code:1} :
        {out:'serving initial configuration', code:0},
      findMarks, marks:[{kind:'test',value:'marker123456'}], secrets:[]
    });
  });
}

test('F-T-051-1266 a WebSocket ping is not a friend request event', async () => {
  const code = section('async function events(', '// The headers of an answer') +
    'const pair = [{id:"a",key:"a"}, {id:"b",key:"b"}];' +
    section('await check("the event channel', '\n}\n\nconst marks');
  const {EventEmitter} = await import('node:events');
  const {randomBytes} = await import('node:crypto');
  const socket = new EventEmitter();
  Object.assign(socket, {destroyed:false, readableEnded:false, destroy() {}});
  const PROTOCOL = 'yaarian.v1';
  function httpsRequest() {
    const req = new EventEmitter();
    req.end = () => req.emit('upgrade', {headers:{'sec-websocket-protocol':PROTOCOL}},socket,Buffer.alloc(0));
    return req;
  }
  await run(code, {
    PROTOCOL, randomBytes, httpsRequest, httpsPort:443, CALLER:'127.0.0.9', ca:'', DOMAIN:'door.test', HOST:'door.test',
    sleep:async () => {}, json:async () => {
      socket.emit('data',Buffer.from([0x89,0]));
      return {status:201};
    }
  });
});

test('F-T-051-1268 a redirect alone cannot prove zero upstream requests', async () => {
  const code = section('const empty =', 'async function startDoor') +
    section('await check("port 80 redirects', 'await check("listens where');
  const HOST = 'door.test:443';
  const seen = [];
  await run(code, {
    HOST, httpPort:80, seen,
    send:async (url, options) => {
      if (options.headers?.Host === 'other.test') return {status:404,headers:{},body:''};
      seen.push({method:'GET',url});
      return {status:308,headers:{location:'https://'+HOST+url},body:''};
    }
  });
});
