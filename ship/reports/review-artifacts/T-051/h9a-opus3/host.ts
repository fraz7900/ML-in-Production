// Makes two worlds (nothing waits; one self_harm report of 1 hour waits), then runs the parts named on the command line.
// Usage, under the lock: host.sh out | pipes | database | words | start
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, writeSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const HERE = `${ROOT}/data/h9a-opus3`;
const BUILT = ["dist/staff/waiting.js"];
const TSX = ["--import", "tsx", "src/staff/waiting.ts"];
// Word for word NO_CHILD of waiting-process.test.ts at the reviewed head.
const NO_CHILD = ["--experimental-transform-types", "--import", `data:text/javascript,${encodeURIComponent(
  'import { registerHooks } from "node:module"; registerHooks({ resolve: (name, context, next) => '
  + 'next(/^\\.\\.?\\/.*\\.js$/.test(name) && context.parentURL?.endsWith(".ts") ? name.replace(/js$/, "ts") : name, context) });')}`,
"src/staff/waiting.ts"];
const envFor = (url: string) => ({ PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url });

interface Out { code: number | null; out: string; err: string; ms: number }
function run(url: string, args: string[], stdio: { out?: number; err?: number } = {}, killMs = 14_000, bin = process.execPath): Promise<Out> {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(bin, args, { cwd: BACKEND, env: envFor(url), stdio: ["ignore", stdio.out ?? "pipe", stdio.err ?? "pipe"] });
    let out = ""; let err = "";
    child.stdout?.on("data", (d) => { out += d; });
    child.stderr?.on("data", (d) => { err += d; });
    const kill = setTimeout(() => child.kill("SIGKILL"), killMs);
    child.on("close", (code) => { clearTimeout(kill); resolve({ code, out, err, ms: Math.round(performance.now() - started) }); });
  });
}
const show = (name: string, r: Out) => console.log(`${name}: exit=${r.code} ${r.ms}ms out=${JSON.stringify(r.out)} err=${JSON.stringify(r.err)}`);

async function pipes(url: string) {
  const dir = mkdtempSync(`${HERE}/pipes-`);
  let n = 0;
  const once = async (args: string[], both: boolean) => {
    const path = join(dir, `p${n += 1}`);
    execFileSync("mkfifo", [path]);
    const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
    const writer = openSync(path, "w");
    for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
      try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
    }
    const r = await run(url, args, both ? { out: writer, err: writer } : { out: writer }, 6_000);
    closeSync(writer); closeSync(filler);
    return `${r.code === null ? "HUNG" : `exit ${r.code}`} ${r.err.trim()} ${r.ms}ms`;
  };
  show("NO_CHILD with ordinary pipes", await run(url, NO_CHILD));
  for (const [name, args, both, times] of [["tsx, both", TSX, true, 5], ["NO_CHILD, stdout alone", NO_CHILD, false, 10],
    ["NO_CHILD, both", NO_CHILD, true, 10], ["built, stdout alone", BUILT, false, 20], ["built, both", BUILT, true, 20]] as const) {
    const results: string[] = [];
    while (results.length < times) results.push(...await Promise.all([1, 2, 3, 4, 5].map(() => once([...args], both))));
    console.log(`${name}: hung ${results.filter((r) => r.startsWith("HUNG")).length} of ${times}\n  ${results.join(" | ")}`);
  }
}

// A way to the database that can wait before it connects, and at a trigger goes silent or is cut.
async function way(url: string, { waitMs = 0, trigger, act = "silent", halfOpen = true }:
{ waitMs?: number; trigger?: (d: Buffer) => boolean; act?: "silent" | "cut" | "end"; halfOpen?: boolean }) {
  const real = new URL(url);
  const sockets: Socket[] = [];
  let reached = false;
  const server = createServer({ allowHalfOpen: halfOpen, pauseOnConnect: true }, (client) => {
    sockets.push(client);
    client.on("error", () => undefined);
    setTimeout(() => {
      const up = connect(Number(real.port), real.hostname);
      sockets.push(up);
      up.on("error", () => undefined);
      client.on("data", (d) => {
        if (reached) return;
        reached = trigger?.(d) ?? false;
        if (!reached) up.write(d);
        else if (act === "cut") { client.destroy(); up.destroy(); }
        else if (act === "end") client.end();
      });
      up.on("data", (d) => { if (!reached) client.write(d); });
      client.resume();
    }, waitMs);
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const there = new URL(url);
  there.hostname = "127.0.0.1";
  there.port = String((server.address() as AddressInfo).port);
  return { url: there.href, close: () => { sockets.forEach((s) => s.destroy()); server.close(); } };
}

async function database(url: string) {
  const has = (word: string) => (d: Buffer) => d.includes(word);
  const goodbye = (d: Buffer) => d[0] === 0x58;
  const cases: [string, Parameters<typeof way>[1]][] = [
    ["nothing wrong", {}],
    ["never answers after the TCP connection", { waitMs: 60_000 }],
    ["silent from the first message", { trigger: () => true }],
    ["cut at the first message", { trigger: () => true, act: "cut" }],
    ["silent at BEGIN", { trigger: has("BEGIN") }],
    ["silent at the query", { trigger: has("FROM reports") }],
    ["cut at the query", { trigger: has("FROM reports"), act: "cut" }],
    ["polite end at the query", { trigger: has("FROM reports"), act: "end" }],
    ["silent at COMMIT", { trigger: has("COMMIT") }],
    ["cut at COMMIT", { trigger: has("COMMIT"), act: "cut" }],
    ["silent at the goodbye", { trigger: goodbye }],
    ["cut at the goodbye", { trigger: goodbye, act: "cut" }],
    ["connected after 1.5 s, silent goodbye", { waitMs: 1_500, trigger: goodbye }],
    ["connected after 2.1 s (budget gone), good goodbye", { waitMs: 2_100, halfOpen: false }],
    ["connected after 2.1 s (budget gone), silent goodbye", { waitMs: 2_100, trigger: goodbye }],
    ["connected after 2.3 s (budget gone), silent goodbye", { waitMs: 2_300, trigger: goodbye }],
  ];
  await Promise.all(cases.map(async ([name, how]) => {
    const w = await way(url, how);
    show(name, await run(w.url, BUILT));
    w.close();
  }));
  const away = new URL(url); away.port = "1";
  show("refused", await run(away.href, BUILT));
}

// The README's start, `timeout -k 2 12 node ... dist/staff/waiting.js`.
async function words(none: string, some: string) {
  const start = ["-k", "2", "12", "node", ...BUILT];
  show("timeout, none", await run(none, start, {}, 20_000, "timeout"));
  show("timeout, some", await run(some, start, {}, 20_000, "timeout"));
  const missing = new URL(none); missing.pathname = "/yaarian_not_there_test";
  show("timeout, no database", await run(missing.href, start, {}, 20_000, "timeout"));
  show("timeout, an argument", await run(none, [...start, "x"], {}, 20_000, "timeout"));
  const dir = mkdtempSync(`${HERE}/fifo-`);
  execFileSync("mkfifo", [join(dir, "cert")]);
  const stuck = new URL(none); stuck.searchParams.set("sslrootcert", join(dir, "cert"));
  show("timeout, a certificate file that never ends", await run(stuck.href, start, {}, 20_000, "timeout"));
}

// What the hard-limit test measures beyond its 8 s: spawn, Node, tsx, and the way out. The 8 s timer fires after 1 ms here,
// so 2000 ms or more would make the committed test red.
async function start(url: string) {
  const preload = `data:text/javascript,${encodeURIComponent("const all = Promise.all.bind(Promise); "
    + "Promise.all = (list) => list.length === 4 ? new Promise(() => setInterval(() => {}, 1000)) : all(list); "
    + "const later = setTimeout; globalThis.setTimeout = (f, ms, ...r) => later(f, ms === 8000 ? 1 : ms, ...r);")}`;
  const args = ["--import", "tsx", "--import", preload, "src/staff/waiting.ts"];
  const cpus = "0,1";
  for (const [busy, side, times] of [[0, 1, 10], [0, 4, 24], [2, 4, 24], [4, 4, 24], [8, 4, 16]] as const) {
    const hogs = Array.from({ length: busy }, () => spawn("taskset", ["-c", cpus, process.execPath, "-e", "for (;;);"], { stdio: "ignore" }));
    const all: number[] = [];
    try {
      while (all.length < times) {
        const some = await Promise.all(Array.from({ length: side }, () => run(url, ["-c", cpus, process.execPath, ...args], {}, 20_000, "taskset")));
        for (const r of some) { if (r.code !== 2 || r.err !== "look_failed\n") console.log("unexpected", r); all.push(r.ms); }
      }
    } finally {
      hogs.forEach((h) => h.kill("SIGKILL"));
    }
    all.sort((x, y) => x - y);
    console.log(`two processors, ${busy} busy loops, ${side} starts at once: n=${all.length} min=${all[0]} median=${all[all.length >> 1]} max=${all.at(-1)} ms | 2000 or more: ${all.filter((ms) => ms >= 2_000).length}`);
  }
}

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const none = await isolatedDatabase();
  const some = await isolatedDatabase();
  const [a, b] = ["acct_h9areviewer000000001", "acct_h9areviewer000000002"];
  try {
    for (const [i, id] of [a, b].entries()) {
      await some.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests)
        VALUES ($1, $2, '2026-12-16', true, 'active', '{music}')`, [id, `rev_${"xy"[i]}`]);
    }
    await some.pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ('rpt_h9areviewer000000001', $1, $2, 'profile', 'self_harm', now() - interval '80 minutes', now() + interval '20 days')`, [a, b]);
    const [n, s] = [none.config.DATABASE_URL, some.config.DATABASE_URL];
    for (const part of process.argv.slice(2)) {
      console.log(`== ${part}`);
      if (part === "out") {
        const r = spawnSync("python3", [`${HERE}/out.py`, "disk"], { cwd: BACKEND, encoding: "utf8",
          env: { ...process.env, URL_NONE: n, URL_SOME: s } });
        console.log(r.stdout, r.stderr);
      }
      if (part === "pipes") await pipes(n);
      if (part === "database") await database(n);
      if (part === "words") await words(n, s);
      if (part === "late") {
        // Connected after the 2 s budget, then a goodbye that is never answered: round 2's command against this one.
        const copy = `${HERE}/copies/0-no-fault/src/staff`;
        await Promise.all(["waiting-r2.ts", "waiting.ts"].flatMap((file) => [2_100, 2_300].map(async (waitMs) => {
          const w = await way(n, { waitMs, trigger: (d) => d[0] === 0x58 });
          show(`${file}, connected after ${waitMs} ms, silent goodbye`, await run(w.url, [...NO_CHILD.slice(0, 3), `${copy}/${file}`]));
          w.close();
        })));
      }
      if (part === "start") await start(n);
    }
  } finally {
    await none.close();
    await some.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
