// fixtry: the planted new copy with a possible repair of the lock test, to show that a small one is enough.
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("./fixtry/projects/yaarian/services/backend/src/calls-keyed-lockcall.test.ts", import.meta.url);
let text = readFileSync(path, "utf8");
for (const [from, to] of [
  // The idle request asks for a pair that F has nothing to do with, so that nothing held here can make it wait.
  [`      const twinRequest = v3Get(vf, v, idleViewer);
`, `      const [other, idler] = await s.users(2);
      const away = await s.callEnabled(other!, idler!);
      const twinRequest = v3Get(vf, v, idleViewer);
`],
  [`idleTime(vf, v, idleViewer, releases)`, `idleTime(away, idler!, idleViewer, releases)`],
  [`    await request.send();
    return request.committedAt() - sent;`, `    expect((await request.send()).statusCode).toBe(200);
    return request.committedAt() - sent;`],
  // A V that was fast waited for nobody: then it was the look at F that came late.
  [`          const slow = request.committedAt() - parkedAt >= SLOW_MS && await idling >= SLOW_MS;
`, `          const twinMs = await idling;
          const slow = request.committedAt() - parkedAt < SLOW_MS || twinMs >= SLOW_MS;
`],
]) {
  if (text.split(from).length !== 2) throw new Error(from);
  text = text.replace(from, () => to);
}
writeFileSync(path, text);
console.log("repaired");
