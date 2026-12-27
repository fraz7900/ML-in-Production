import { execFileSync } from 'node:child_process';
const { REV, FAULT } = process.env;
function insert(src, target, replacement) {
  if (src.split(target).length !== 2) throw Error('source drift ' + target);
  return src.replace(target, () => replacement);
}
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: 'dressfix2-s', enforce: 'pre',
    transform(src, id) {
      if (id.endsWith('/src/upgrade.test.ts')) {
        if (REV === 'base') src = execFileSync('git', ['show',
          'faa74ed440f68e16ea6e5947b8979b98abc948d1:projects/yaarian/services/backend/src/upgrade.test.ts'], {encoding:'utf8'});
        if (src.includes('acceptedConnections') !== (REV === 'head')) throw Error('wrong file');
        return src + '\nprocess.stderr.write("TEST ' + REV + ' ' + FAULT + '\\n");';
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
