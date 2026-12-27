// node run.mjs "a,b" "c": every argument is a lane; lanes run side by side, the probes of a lane one after the other. Output in <name>.log.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
const tsx = "projects/yaarian/node_modules/.bin/tsx"; const dir = "data/f6e-o/";
const schemas = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith(".mts")).map((f) => [f.slice(0, -4),
  [...fs.readFileSync(dir + f, "utf8").matchAll(/\bdb\(\s*["'](s[a-z0-9]+)["']/g)].map((m) => m[1])]));
schemas.b = [...schemas.b, ...schemas.full, ...schemas.traced]; schemas.plan = [...schemas.plan, ...schemas.churn];
await Promise.all(process.argv.slice(2).map(async (lane) => {
  for (const n of lane.split(",")) {
    spawnSync(tsx, [dir + "reset.mts", ...schemas[n]], { stdio: "inherit" });
    const t = Date.now(); const out = fs.openSync(dir + n + ".log", "w");
    const code = await new Promise((r) => spawn(tsx, [dir + n + ".mts"], { stdio: ["ignore", out, out], timeout: 110_000 }).on("exit", (c, s) => r(c ?? s)));
    console.log(n, "exit", code, ((Date.now() - t) / 1000).toFixed(1), "s");
  }
}));
