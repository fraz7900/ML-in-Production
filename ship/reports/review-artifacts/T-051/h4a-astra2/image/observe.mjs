import { Server } from 'node:http';
import { writeSync } from 'node:fs';
const scenario = process.env.REVIEW_CASE;
const write = value => writeSync(2, 'REVIEW-' + scenario + ' ' + value + '\n');
const emit = Server.prototype.emit;
if (scenario === 'startup') {
  write(process.env.DISCOVERY_CURSOR_SECRET);
  process.exit(1);
}
let blocked = false;
let wrong = false;
let lastAgent;
Server.prototype.emit = function (event, ...args) {
  if (scenario === 'upgrade' && event === 'upgrade' && args[0].socket.remoteAddress.includes("127.77.")) {
    write(args[0].socket.remoteAddress);
  }
  if (event === 'request') {
    const req = args[0];
    const ua = req.headers['user-agent'];
    if (ua?.startsWith('mkagent')) {
      lastAgent = ua;
      if (req.url === '/v1/blocks') blocked = true;
      if (req.url.startsWith('/v1/friendships?')) wrong = true;
      switch (scenario) {
        case 'queryhex':
          if (req.url.startsWith('/v1/friendships?')) write(Buffer.from(req.url).toString('hex'));
          break;
        case 'prefix':
          if (req.headers.authorization?.startsWith('Bearer yr1_')) write(req.headers.authorization.slice(11,27));
          break;
        case 'oneoff': break;
        case 'peer': write(req.socket.remoteAddress); break;
        case 'parsed': write(req.headers.forwarded.split(';')[0].slice(4)); break;
        case 'url': write(req.url); break;
        case 'buffer': if (req.headers.authorization) write(JSON.stringify(Buffer.from(req.headers.authorization))); break;
        case 'error': if (req.headers['invitation-code']) write(new Error(req.headers['invitation-code']).message); break;
        case 'json': write(JSON.stringify(ua).replaceAll('m', '\\u006d')); break;
      }
    }
  }
  return emit.call(this, event, ...args);
};
if (scenario === 'oneoff' && process.env.ERASING?.startsWith('mkset')) {
  write(Buffer.from('xx'+process.env.ERASING+'tail').toString('base64'));
}
// Only the final backend sees a block and never sees the wrong query.
if (scenario === 'late') process.on('SIGTERM', () => {
  if (blocked && !wrong) write(lastAgent);
});
