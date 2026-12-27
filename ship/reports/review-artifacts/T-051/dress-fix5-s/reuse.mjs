import { execFileSync } from 'node:child_process';
const { REV, FAULT } = process.env;
function insert(src, target, replacement) {
  if (src.split(target).length !== 2) throw Error('source drift ' + target);
  return src.replace(target, () => replacement);
}
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: 'dressfix3-s', enforce: 'pre',
    transform(src, id) {
      if (id.endsWith('/src/upgrade.test.ts')) {
        if (REV === 'base') src = execFileSync('git', ['show',
          'faa74ed440f68e16ea6e5947b8979b98abc948d1:projects/yaarian/services/backend/src/upgrade.test.ts'], {encoding:'utf8'});
        if (src.includes('function within') !== (REV === 'head')) throw Error('wrong file');
        if (FAULT === 'stall') src = insert(src,'if (text) socket.write(text);',
          'if (text) { socket.write(text); process.stderr.write("REVIEW stall 400ms\\n"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,400); }');
        if (FAULT === 'edge' || FAULT === 'delay417') src = insert(src,'answer += chunk;', 
          'if (chunk.toString().includes("417 Expectation")) process.stderr.write("REVIEW 417 delivered after " + (performance.now()-globalThis.armed) + " ms\\n"); answer += chunk;');
        return src + '\nprocess.stderr.write("TEST ' + REV + ' ' + FAULT + '\\n");';
      }
      if (id.endsWith('/src/app.ts')) {
        src += '\nprocess.stderr.write("REVIEW app loaded ' + FAULT + '\\n");';
        if (FAULT === 'retain') return insert(src,'latest.delete(socket);','process.stderr.write("REVIEW retained answered response\\n");');
        if (FAULT === 'http500') {
          const target = 'latest.set(socket, response);';
          return insert(src,target,target+' if (request.url === "/v1/discovery") response.once("finish",()=>{process.stderr.write("REVIEW refused HTTP armed 500ms\\n");setTimeout(()=>{process.stderr.write("REVIEW refused HTTP cut destroyed="+socket.destroyed+"\\n");socket.destroy()},500)});');
        }
        if (FAULT === 'edge' || FAULT === 'delay417') {
          const target = 'response.writeHead(417, { "content-length": 0 }).end();';
          const ms = FAULT === 'edge' ? 305 : 650;
          return insert(src,target, 'globalThis.armed=performance.now(); process.stderr.write("REVIEW armed 417 '+ms+'ms\\n"); setTimeout(()=>{'+target+'},'+ms+');');
        }
        if (FAULT === 'left500' || FAULT === 'idle100') {
          const target = 'latest.set(socket, response);';
          const ms = FAULT === 'left500' ? 500 : 100;
          return insert(src,target,target+' response.once("finish",()=>{setTimeout(()=>{process.stderr.write("REVIEW timer '+ms+'ms destroyed="+socket.destroyed+"\\n");socket.destroy()},'+ms+')});');
        }
        if (FAULT !== 'reuse') return src;
      }
      if (FAULT === 'reuse' && id.endsWith('/src/app.ts')) {
        // An erroneous second-use timeout for a socket reused by HTTP or upgraded to WS.
        const hook = 'app.server.on("request", owe);';
        return insert(src, hook, hook + `
          const used = new WeakSet();
          function recordUse(request) {
            const s = request.socket;
            if (used.has(s)) {
              process.stderr.write("ARM 180ms " + request.url + "\\n");
              setTimeout(() => {
                process.stderr.write("CUT " + request.url + " alreadyClosed=" + s.destroyed + "\\n");
                s.destroy();
              }, 180);
            }
            used.add(s);
          }
          app.server.on("request", recordUse);
          app.server.on("upgrade", recordUse);`);
      }
      if (['late', 'wrong'].includes(FAULT) && id.endsWith('/src/client-version.ts')) {
        const refusal = 'throw new HttpError(403, "client_too_old");';
        return insert(src, refusal, FAULT === 'late'
          ? '{ process.stderr.write("DELAY 650ms\\n"); await new Promise(r=>setTimeout(r,650)); ' + refusal + ' }'
          : '{ process.stderr.write("WRONG 409\\n"); throw new HttpError(409, "conflict"); }');
      }
    }
  }]
};
