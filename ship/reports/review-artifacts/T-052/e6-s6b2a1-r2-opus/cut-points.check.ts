// Question 6: the real process behind a small proxy that cuts the connection after the n-th message block of the server,
// for every n until the command runs through: between two queries as well as inside one. By end (FIN) and by reset (RST).
// @ts-nocheck
import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";
import { makeKit } from "./kit.ts";

const { world, sql } = makeKit();
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";

async function run(args, cutAfter, how, late) {
  const target = new URL(world.pool.options.connectionString);
  let blocks = 0, cut = false;
  const server = createServer((down) => {
    const up = connect(Number(target.port), target.hostname);
    down.on("error", () => undefined); up.on("error", () => undefined);
    down.on("data", (data) => up.write(data));
    down.on("close", () => up.destroy()); up.on("close", () => down.destroy());
    up.on("data", (data) => {
      blocks++;
      const stop = () => { cut = true; if (how === "reset") down.resetAndDestroy(); else down.destroy(); up.destroy(); };
      if (blocks > cutAfter) return stop(); // instead of the answer: inside a query
      down.write(data);
      if (blocks === cutAfter && late) setTimeout(stop, 0); // just after the answer: between two queries
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = new URL(target.href); url.port = String(server.address().port);
  const child = spawn(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", ...args], { cwd: backend,
    env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: url.href } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  const code = await new Promise((done) => child.on("close", done));
  await new Promise((done) => server.close(done));
  return { code, out: out.trim(), err: err.trim(), blocks, cut };
}

for (const args of [["check"], ["dry-run"], ["go-on", "--yes"]]) it(`${args.join(" ")}: cut anywhere`, async () => {
  const free = await run(args, Infinity, "end", false);
  expect([free.code, free.err]).toEqual([0, ""]);
  const bad = [], seen = {};
  for (const [how, late] of [["end", false], ["end", true], ["reset", false]]) for (let n = 0; n <= free.blocks; n++) {
    const said = await run(args, n, how, late);
    const failed = said.code === 1 && said.err === "erase_failed" && said.out === "";
    const whole = said.code === 0 && said.err === "" && said.out.split("\n").length === free.out.split("\n").length;
    const key = `${how}${late ? "-between" : "-inside"} ${failed ? "erase_failed" : whole ? "whole answer, 0" : "OTHER"}`;
    (seen[key] ??= []).push(n);
    if (!failed && !(whole && (n >= free.blocks - 1))) bad.push({ how, late, n, ...said });
  }
  console.log(args.join(" "), "server blocks", free.blocks, JSON.stringify(seen));
  for (const b of bad.slice(0, 4)) console.log(JSON.stringify(b).slice(0, 700));
  expect(bad.length).toBe(0);
});
