// Every route of the joined server: what an app that is too old, and one that is not signed in, is told first.
// node --import tsx, from projects/yaarian. Nothing listens; the database named does not exist, so a 5xx means "went that far".
import { createRequire } from "node:module";
const root = new URL("../../../projects/yaarian/", import.meta.url);
const { buildApp } = await import(new URL("services/backend/src/app.ts", root).href);
const { readConfig } = await import(new URL("services/backend/src/config.ts", root).href);
const { OPEN_TO_OLD_APPS } = await import(new URL("services/backend/src/client-version.ts", root).href);
const { Redis } = createRequire(new URL("package.json", root))("ioredis");
const REDIS_URL = "redis://127.0.0.1:6379/11";
const redis = new Redis(REDIS_URL);
if (await redis.dbsize() !== 0) throw new Error("Redis number 11 is not empty");
const app = buildApp({ config: readConfig({ DEPLOY_ENV: "test", REDIS_URL, INVITATION_REQUIRED: "true", MIN_CLIENT_VERSION: "2.0.0",
  DATABASE_URL: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_j1opus_none" }) }); // pragma: allowlist secret
try {
  await app.ready();
  // printRoutes without shared prefixes: one line for each path, its methods in brackets, indented under its parent.
  const stack = []; const routes = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split("\n")) {
    const found = /^([│ ]*)[├└]── (\S*)(?: \(([^)]*)\))?/.exec(line);
    if (!found) continue;
    const depth = found[1].length / 4;
    stack.length = depth;
    stack[depth] = found[2];
    for (const method of (found[3] ?? "").split(", ").filter(Boolean)) routes.push([method, stack.join("")]);
  }
  const groups = {};
  for (const [method, url] of routes) {
    const ask = async (headers) => { const reply = await app.inject({ method, url: url.replace(/:\w+/g, "x"), headers });
      let word = ""; try { word = JSON.parse(reply.body).error ?? ""; } catch { /* no JSON */ } return `${reply.statusCode} ${word}`.trim(); };
    const old = { "client-version": "1.0.0" }; const now = { "client-version": "2.0.0" };
    const seen = [`open to old apps: ${OPEN_TO_OLD_APPS.has(`${method} ${url}`)}`, `old: ${await ask(old)}`, `no version: ${await ask({})}`, `current, not signed in: ${await ask(now)}`,
      `old, repeated 40 times: ${await (async () => { let last; for (let i = 0; i < 40; i++) last = await ask(old); return last; })()}`].join(" | ");
    (groups[seen] ??= []).push(`${method} ${url}`);
  }
  console.log(`${routes.length} routes`);
  for (const [seen, all] of Object.entries(groups)) console.log(`${seen}\n    ${all.join(", ")}`);
  const missing = [...OPEN_TO_OLD_APPS].filter((entry) => !routes.some((route) => route.join(" ") === entry));
  console.log("on the open list without a route:", missing.join(", ") || "none");
} finally {
  await app.close();
  const keys = await redis.keys("*");
  if (keys.length) await redis.del(...keys); // number 11 was empty before the run, asked above
  await redis.quit();
}
