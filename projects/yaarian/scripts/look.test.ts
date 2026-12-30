// infra/server/look.sh, with a docker, df, free and curl of our own first in PATH and a pretended service on 127.0.0.1:
// no container is touched and nothing leaves this computer. Run: `npx tsx scripts/look.test.ts`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const LOOK = fileURLToPath(new URL("../infra/server/look.sh", import.meta.url));
const GOOD_URGENT = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok";
const WORDS = ["startup_failed", "room_cleanup_stuck", "call_must_end_failed", "talk_insert_met_row"];
const ADDRESSES = ["well", "urgent", "erasing"] as const;
type Address = (typeof ADDRESSES)[number];
const PROJECT = `look-test-${process.pid}`;
const LOCK = `/run/lock/${PROJECT}-look.lock`;

// One stand-in for docker, df and free: it answers from the files <key>, <key>.err, .code and .gate in is/ beside it.
const FAKE = `#!/usr/bin/env bash
dir=\${0%/*}/is key=\${0##*/}
if [ "$key" = docker ]; then
  key=$1
  [ "$key" = inspect ] && key=\${!#} && key=\${key%-1} && key=\${key##*-}
  [ "$key" = exec ] && case "$*" in *waiting.js*) key=urgent ;; *) key=erase ;; esac
fi
[ "$key" = df ] && [[ "$*" != *--output=pcent* ]] && key=dfP
echo "\${0##*/} $*" >> "$dir/../argv"
env | grep -q secret && echo "$key" >> "$dir/../leaks"
while [ -f "$dir/$key.gate" ]; do sleep 0.05; done
[ -f "$dir/$key.err" ] && cat "$dir/$key.err" >&2
cat "$dir/$key"
exit "$(cat "$dir/$key.code" 2>/dev/null || echo 0)"
`;
const CURL = '#!/bin/sh\necho "curl $*" >> "${0%/*}/argv"\nenv | grep -q secret && echo curl >> "${0%/*}/leaks"\nexec /usr/bin/curl "$@"\n';
const HANG = "#!/bin/sh\nexec sleep 100\n";
const root = mkdtempSync(path.join(tmpdir(), "look-"));
after(() => { rmSync(root, { recursive: true, force: true }); rmSync(LOCK, { force: true }); });

const state = (status = "running", health = "healthy", restarts = 0, ageSeconds = 3600) =>
  `${status} ${health} ${restarts} @${ageSeconds}@\n`; // the time is made when the case runs
const df = (percent: number) => `Use%\n ${percent}%\n`;
const free = (available: number | string) => `       total used free shared buff/cache available\nMem: 2000 1 1 1 1 ${available}\n`;
const allWell = (): Record<string, string> => ({
  postgres: state(), redis: state(), backend: state(), info: "/var/lib/docker\n", df: df(79), free: free(257),
  dfP: "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/x 100 1 99 79% /\n",
  logs: '{"error":"internal"}\n'.repeat(3), urgent: `${GOOD_URGENT}\n`, erase: "erasing=off\nresult=ok\n",
});

interface Call { method: string | undefined; url: string; headers: IncomingHttpHeaders; body: string }
interface World {
  files?: Record<string, string>;
  tools?: Record<string, string>;
  settings?: Record<string, string>; // {port} is the pretended service's
  env?: Record<string, string>; // what the caller's shell holds
  mode?: number;
  script?: string;
  ready?: number | "hang" | "short";
  service?: Partial<Record<Address, number | "hang" | "away" | "short">>;
}

async function look(world: World = {}) {
  const dir = mkdtempSync(path.join(root, "case-"));
  const calls: Call[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const url = request.url ?? "";
      if (url.startsWith("/secret-")) calls.push({ method: request.method, url, headers: request.headers, body });
      const answer = url.startsWith("/secret-") ? world.service?.[url.slice(8) as Address] ?? 200 : world.ready ?? 200;
      if (answer === "short") response.writeHead(200, { "content-length": "10" }).write("x", () => response.socket?.destroy());
      else if (typeof answer === "number") response.writeHead(answer, { location: "/secret-followed" }).end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref(); // a case that fails must not keep the run open
  const { port } = server.address() as AddressInfo;
  const now = (text: string) => text.replace(/@(\d+)@/g, (_, age) => new Date(Date.now() - Number(age) * 1000).toISOString());
  mkdirSync(path.join(dir, "is"));
  for (const [name, text] of Object.entries({ ...allWell(), ...world.files })) writeFileSync(path.join(dir, "is", name), now(text));
  const tools = { docker: FAKE, df: FAKE, free: FAKE, curl: CURL, ...world.tools };
  for (const [name, text] of Object.entries(tools)) writeFileSync(path.join(dir, name), text, { mode: 0o755 });
  writeFileSync(path.join(dir, ".curlrc"), 'header = "X-Marked: 1"\n');
  const address = (name: Address) => `http://127.0.0.1:${world.service?.[name] === "away" ? 1 : port}/secret-${name}`;
  const settings = Object.fromEntries(Object.entries({
    YAARIAN_LOOK_PORT: String(port), YAARIAN_LOOK_PROJECT: PROJECT, YAARIAN_LOOK_WELL_URL: address("well"),
    YAARIAN_LOOK_URGENT_URL: address("urgent"), YAARIAN_LOOK_ERASING_URL: address("erasing"), ...world.settings,
  }).map(([name, value]) => [name, value.replaceAll("{port}", String(port))]));
  const file = path.join(dir, "settings");
  writeFileSync(file, `# the settings\n\n${Object.entries(settings).map((pair) => pair.join("=")).join("\n")}\n`, { mode: world.mode ?? 0o600 });
  const env = { PATH: `${dir}:/usr/bin:/bin`, HOME: dir, ...settings, ...world.env };
  const start = (...args: string[]) => {
    const child = spawn("bash", [world.script ?? LOOK, ...args.length ? args : [file]], { env, timeout: 60_000 });
    let out = "", err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    const began = Date.now();
    const done = once(child, "close").then(([code]) => ({
      code, out, err, seconds: (Date.now() - began) / 1000,
      bad: out.split("\n").filter((line) => line.endsWith(" not ok")).map((line) => line.slice(0, -7)).sort(),
    }));
    return { child, done };
  };
  const called = () => calls.map((call) => call.url.slice("/secret-".length)).sort();
  const read = (name: string) => existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), "utf8") : "";
  // Waits until the look has come to this command.
  const reached = async (text: string) => {
    for (let i = 0; i < 400 && !read("argv").includes(text); i++) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(read("argv").includes(text), text);
  };
  return { dir, start, calls, called, read, reached };
}

async function once_(world: World) {
  const set = await look(world);
  const result = await set.start().done;
  return { ...result, calls: set.calls, called: set.called(), argv: set.read("argv"), leaks: set.read("leaks") };
}

// Every row is tried, so that a run names all that fail.
async function each<T>(rows: T[], check: (row: T) => Promise<void>) {
  const failed: string[] = [];
  for (const row of rows) await check(row).catch((error: Error) => failed.push(`${JSON.stringify(row)}: ${error.message.slice(0, 300)}`));
  assert.deepEqual(failed, []);
}

test("all well: each address is called once, with nothing but the call, whatever the caller's shell holds", async () => {
  const proxy = "http://127.0.0.1:1";
  const got = await once_({ env: { http_proxy: proxy, well_url: "old", urgent_url: "old", erasing_url: "old" } });
  assert.equal(got.code, 0, got.out);
  assert.deepEqual([got.err, got.leaks, got.called], ["", "", ["erasing", "urgent", "well"]]);
  for (const call of got.calls) {
    assert.deepEqual([call.method, call.body, Object.keys(call.headers).sort()], ["GET", "", ["accept", "host"]]);
  }
  assert.equal(got.out.trim().split("\n").sort().join(), ["backend", "call_erasing", "call_urgent", "call_well", "disk",
    "erasing", "log", "memory", "postgres", "ready", "redis", "restarts", "urgent"].map((name) => `${name} ok`).join());
  assert.doesNotMatch(got.argv, /secret/);
  assert.ok(got.argv.includes(`logs --since 10m ${PROJECT}-backend-1\n`), got.argv);
  // Both commands run inside the server's container under their own limit, one after the other.
  assert.match(got.argv, /backend-1 timeout -k 2 12 node dist\/staff\/waiting\.js\n(.*\n)*.*backend-1 timeout -k 2 10 node dist\/safety\/erase\/main\.js check\n/);
});

// name, what differs, the lines that say `not ok` apart from the call's own; the address they belong to stays away.
const NOT_OK: [string, World, string[], Address][] = [
  ["readyz answers 503", { ready: 503 }, ["ready"], "well"],
  ["readyz is cut off", { ready: "short" }, ["ready"], "well"],
  ["postgres stopped", { files: { postgres: state("exited") } }, ["postgres"], "well"],
  ["redis unhealthy", { files: { redis: state("running", "unhealthy") } }, ["redis"], "well"],
  ["no backend container", { files: { "backend.code": "1" } }, ["backend", "restarts"], "well"],
  ["restarted lately", { files: { backend: state("running", "healthy", 1, 590) } }, ["restarts"], "well"],
  ["no start time", { files: { backend: "running healthy 1\n" } }, ["backend", "restarts"], "well"],
  ["date says nonsense", { tools: { date: "#!/bin/sh\necho zzz\n" } }, ["restarts"], "well"],
  ["disk at 80 %", { files: { df: df(80), dfP: "F\n/dev/disk name 100 85 15 80% /\n" } }, ["disk"], "well"],
  ["df fails", { files: { "df.code": "1", "dfP.code": "1" } }, ["disk"], "well"],
  ["no docker root", { files: { "info.code": "1" } }, ["disk"], "well"],
  ["256 MB available", { files: { free: free(256) } }, ["memory"], "well"],
  ["free says nonsense", { files: { free: free("x[$(echo marked)]") } }, ["memory"], "well"],
  ["a higher memory limit set", { settings: { YAARIAN_LOOK_MIN_MEMORY_MB: "257" } }, ["memory"], "well"],
  ["a limit too long", { settings: { YAARIAN_LOOK_MIN_MEMORY_MB: "18446744073709551616" } }, ["memory"], "well"],
  ...WORDS.map((word): [string, World, string[], Address] =>
    [`${word} in the log`, { files: { logs: `{"error":"${word}"}\n` } }, ["log"], "well"]),
  ["a bare word on the log's stderr", { files: { "logs.err": "startup_failed\n" } }, ["log"], "well"],
  ["internal four times", { files: { logs: '{"error":"internal"}\n'.repeat(4) } }, ["log"], "well"],
  ["docker logs fails", { files: { "logs.code": "1" } }, ["log"], "well"],
  ["a report about the reader", { files: { urgent: `${GOOD_URGENT.replace("about_reader=0", "about_reader=1")}\n` } }, ["urgent"], "urgent"],
  ["0 without a line", { files: { urgent: "" } }, ["urgent"], "urgent"],
  ["half a line", { files: { urgent: "urgent_unopened=0 oldest_h" } }, ["urgent"], "urgent"],
  ["a blank line beside the good one", { files: { urgent: `${GOOD_URGENT}\n\n` } }, ["urgent"], "urgent"],
  ["a NUL in the line", { files: { urgent: `${GOOD_URGENT.replace("=ok", "=o\0k")}\n` } }, ["urgent"], "urgent"],
  ["1 with its line", { files: { urgent: "urgent_unopened=1 oldest_hours=2 about_reader=0 result=waiting\n", "urgent.code": "1" } }, ["urgent"], "urgent"],
  ["2 with a word", { files: { urgent: "", "urgent.err": "look_failed\n", "urgent.code": "2" } }, ["urgent"], "urgent"],
  ["the inner timeout", { files: { "urgent.code": "124" } }, ["urgent"], "urgent"],
  ["erasing late", { files: { erase: "erasing=all\nresult=late\n", "erase.code": "1" } }, ["erasing"], "erasing"],
  ["erase check ends 1 with a good line", { files: { "erase.code": "1" } }, ["erasing"], "erasing"],
  ["a line after the good one", { files: { erase: "result=ok\nx\n" } }, ["erasing"], "erasing"],
];

test("each thing not well keeps its own address away, and no other", async () => {
  await each(NOT_OK, async ([, world, bad, address]) => {
    const got = await once_(world);
    assert.deepEqual([got.code, got.err, got.bad], [1, "", [...bad, `call_${address}`].sort()]);
    assert.deepEqual(got.called, ADDRESSES.filter((other) => other !== address).sort());
  });
});

test("what still counts as well", async () => {
  await each<World>([
    { files: { backend: state("running", "healthy", 3, 610) } },
    { files: { backend: state("running", "healthy", 0, 5) } },
    { files: { "urgent.err": "a word\n" } },
    // Only the words as the server says them count, not a route or another line that holds one.
    { files: { logs: '{"method":"POST","route":"/internal/livekit","status":204}\n'.repeat(4) } },
  ], async (world) => { assert.equal((await once_(world)).code, 0); });
});

test("a service that hangs, fails, moves or is cut off, and an odd address: the others are still called", async () => {
  await each<[World, Address]>([
    [{ service: { well: "hang" } }, "well"], [{ service: { urgent: 500 } }, "urgent"],
    [{ service: { erasing: "away" } }, "erasing"], [{ service: { well: 302 } }, "well"],
    [{ service: { well: "short" } }, "well"], [{ settings: { YAARIAN_LOOK_URGENT_URL: "" } }, "urgent"],
    [{ settings: { YAARIAN_LOOK_WELL_URL: "http://a:b@127.0.0.1:{port}/secret-well" } }, "well"],
  ], async ([world, address]) => {
    const got = await once_(world);
    assert.deepEqual([got.code, got.err, got.bad], [1, "", [`call_${address}`]]);
    assert.ok(!got.called.includes("followed"));
    for (const other of ADDRESSES.filter((name) => name !== address)) assert.ok(got.called.includes(other), other);
  });
});

test("a settings file that is not as it must be: nothing is looked at or called, and nothing in it is run", async () => {
  await each<World>([{ settings: { OTHER: "1" } }, { mode: 0o644 }], async (world) => {
    const got = await once_(world);
    assert.deepEqual([got.code, got.out, got.called], [1, "settings not ok\n", []]);
  });
  const none = await look();
  assert.equal((await none.start("/nowhere").done).out, "settings not ok\n");
  const run = await look({ settings: { YAARIAN_LOOK_PORT: "$(touch {port}.ran)" } });
  assert.deepEqual((await run.start().done).bad, ["call_well", "ready"]);
  assert.doesNotMatch(run.read("argv"), /\.ran/);
});

test("what hangs ends with the whole look before 45 seconds: docker, /readyz, and a helper with no limit", async () => {
  const hung = Object.fromEntries(["docker", "df", "free"].map((name) => [name, HANG]));
  await each<[World, string[]]>([
    [{ tools: hung }, []], [{ ready: "hang" }, ["erasing", "urgent"]], [{ tools: { date: HANG } }, ["erasing", "urgent"]],
  ], async ([world, called]) => {
    const got = await once_(world);
    assert.notEqual(got.code, 0);
    assert.deepEqual([got.err, got.called], ["", called]);
    assert.ok(got.seconds < 45, `${got.seconds} s`);
  });
});

test("nothing of a log, an answer or an address is said or sent", async () => {
  const marked = "MARKED-value startup_failed MARKED\n";
  const got = await once_({ files: {
    logs: marked, "logs.err": marked, urgent: marked, "urgent.err": marked, erase: marked, "erase.err": marked,
    backend: marked, info: marked, df: marked, free: marked,
  } });
  assert.equal(got.code, 1);
  assert.doesNotMatch(`${got.out}${got.err}${JSON.stringify(got.calls)}`, /MARKED|secret-|127\.0\.0\.1/);
});

test("a second look ends at once and calls nothing, also after the script was replaced", async () => {
  const script = path.join(root, "look.sh"), next = path.join(root, "next.sh");
  copyFileSync(LOOK, script);
  const set = await look({ script, files: { "urgent.gate": "" } });
  const first = set.start();
  await set.reached("waiting.js");
  copyFileSync(LOOK, next);
  renameSync(next, script);
  const second = await set.start().done;
  assert.deepEqual([second.code, second.out, second.err], [1, "lock not ok\n", ""]);
  rmSync(path.join(set.dir, "is", "urgent.gate"));
  assert.equal((await first.done).code, 0);
  assert.deepEqual(set.called(), ["erasing", "urgent", "well"]);
});

test("a lock that cannot be opened", async () => {
  rmSync(LOCK, { force: true });
  mkdirSync(LOCK);
  const got = await once_({});
  rmdirSync(LOCK);
  assert.deepEqual([got.code, got.out, got.called], [1, "lock not ok\n", []]);
});

test("a TERM ends the whole look: nothing is called after it, and the next look can start", async () => {
  const set = await look({ files: { "urgent.gate": "" } });
  const first = set.start();
  await set.reached("waiting.js");
  first.child.kill("SIGTERM");
  setTimeout(() => rmSync(path.join(set.dir, "is", "urgent.gate"), { force: true }), 1000);
  await first.done;
  assert.ok(!set.called().includes("urgent") && !set.called().includes("erasing"), set.called().join());
  assert.equal((await once_({})).code, 0);
});
