// After patch.mjs: faults of round 2. quick503: the PUT answers 503 at once, before any lock; first503: only in round 1;
// tinyCap: the lock cap is 15 ms instead of 1 s. fix-routes.test.ts: a 503 excuses only when it took over 900 ms.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "m/services/backend/src");
const change = (from, to, pairs) => {
  let text = readFileSync(join(src, from), "utf8");
  for (const [old, next] of pairs) {
    if (text.split(old).length !== 2) throw new Error(`${from}: not exactly one match for ${old.slice(0, 70)}`);
    text = text.replace(old, () => next);
  }
  writeFileSync(join(src, to), text);
};
change("consent/v3.ts", "consent/v3.ts", [
  ['  if (zz.fault("put500")) throw new HttpError(500, "internal");\n',
    '  if (zz.fault("put500")) throw new HttpError(500, "internal");\n'
    + '  if (zz.fault("quick503") || (zz.fault("first503") && zz.round.n === 1)) throw new HttpError(503, "internal");\n'],
]);
change("budget.ts", "budget.ts", [
  ["Math.min(remaining, caps.lockCapMs ?? remaining)", 'Math.min(remaining, zz.fault("tinyCap") && zz.round.armed ? 15 : caps.lockCapMs ?? remaining)'],
]);
change("consent-v3-routes.test.ts", "fix-routes.test.ts", [
  [".finally(() => { settled = true; });\n        zz.round.armed = true;", ".finally(() => { settled = true; tookMs = Date.now() - before; });\n        zz.round.armed = true;"],
  ["        let settled = false;\n        const stood = watchStandstill();\n", "        let settled = false;\n        let tookMs = 0;\n        const stood = watchStandstill();\n"],
  [": response.statusCode === 503 ? \"the request gave up", ": response.statusCode === 503 && tookMs > 900 ? \"the request gave up"],
]);
console.log("patched 2");
