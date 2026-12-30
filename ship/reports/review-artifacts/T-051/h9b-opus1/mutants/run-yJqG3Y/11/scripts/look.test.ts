// infra/server/look.sh, with a docker, df, free and curl of our own first in PATH and a pretended service on 127.0.0.1:
// no container is touched and nothing leaves this computer. Run: `npx tsx scripts/look.test.ts`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// One stand-in for docker, df and free: it answers from the files <key>, <key>.err, .code, .wait of the case.
const FAKE = `#!/usr/bin/env bash
key=\${0##*/}
if [ "$key" = docker ]; then
  key=$1
  [ "$key" = inspect ] && key=\${!#}
  [ "$key" = exec ] && case "$*" in *waiting.js*) key=urgent ;; *) key=erase ;; esac
fi
echo "\${0##*/} $*" >> "$FAKE_DIR/argv"
[ -f "$FAKE_DIR/$key.wait" ] && sleep "$(cat "$FAKE_DIR/$key.wait")"
[ -f "$FAKE_DIR/$key.err" ] && cat "$FAKE_DIR/$key.err" >&2
cat "$FAKE_DIR/$key"
exit "$(cat "$FAKE_DIR/$key.code" 2>/dev/null || echo 0)"
`;
const bin = mkdtempSync(path.join(tmpdir(), "look-"));
for (const name of ["docker", "df", "free"]) writeFileSync(path.join(bin, name), FAKE, { mode: 0o755 });
writeFileSync(path.join(bin, "curl"), '#!/bin/sh\necho "curl $*" >> "$FAKE_DIR/argv"\nexec /usr/bin/curl "$@"\n');
chmodSync(path.join(bin, "curl"), 0o755);
after(() => rmSync(bin, { recursive: true, force: true }));

const state = (status = "running", health = "healthy", restarts = 0, ageSeconds = 3600) =>
  `${status} ${health} ${restarts} ${new Date(Date.now() - ageSeconds * 1000).toISOString()}\n`;
const df = (percent: number) => `Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/x 100 1 99 ${percent}% /\n`;
const free = (available: number | string) => `       total used free shared buff/cache available\nMem: 2000 1 1 1 1 ${available}\n`;
const allWell = (): Record<string, string> => ({
  "yaarian-server-postgres-1": state(), "yaarian-server-redis-1": state(), "yaarian-server-backend-1": state(),
  info: "/var/lib/docker\n", df: df(79), free: free(256), logs: '{"error":"internal"}\n'.repeat(3),
  urgent: `${GOOD_URGENT}\n`, erase: "erasing=off\nresult=ok\n",
});

interface Call { method: string | undefined; url: string | undefined; headers: IncomingHttpHeaders; body: string }
interface World {
  files?: Record<string, string>;
  env?: Record<string, string>;
  ready?: number | "hang";
  service?: Partial<Record<Address, number | "hang" | "away">>;
}

async function look(world: World = {}) {
  const dir = mkdtempSync(path.join(bin, "case-"));
  for (const [name, text] of Object.entries({ ...allWell(), ...world.files })) writeFileSync(path.join(dir, name), text);
  const calls: Call[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const name = ADDRESSES.find((address) => request.url === `/secret-${address}`);
      if (name) calls.push({ method: request.method, url: request.url, headers: request.headers, body });
      const answer = name ? world.service?.[name] ?? 200 : world.ready ?? 200;
      if (typeof answer === "number") response.writeHead(answer).end("x");
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref(); // a case that fails must not keep the run open
  const { port } = server.address() as AddressInfo;
  const url = (name: Address) => `http://127.0.0.1:${world.service?.[name] === "away" ? 1 : port}/secret-${name}`;
  const env = {
    PATH: `${bin}:/usr/bin:/bin`, FAKE_DIR: dir, YAARIAN_LOOK_PORT: String(port), YAARIAN_LOOK_WELL_URL: url("well"),
    YAARIAN_LOOK_URGENT_URL: url("urgent"), YAARIAN_LOOK_ERASING_URL: url("erasing"), ...world.env,
  };
  const start = () => {
    const child = spawn("bash", [LOOK], { env, timeout: 60_000 });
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
  const close = () => { server.closeAllConnections(); server.close(); };
  const called = () => calls.map((call) => call.url!.slice("/secret-".length)).sort();
  return { start, close, calls, called, argv: () => readFileSync(path.join(dir, "argv"), "utf8") };
}

async function once_(world: World) {
  const set = await look(world);
  const result = await set.start().done;
  set.close();
  return { ...result, calls: set.calls, called: set.called(), argv: set.argv() };
}

test("all well: each address is called once, with nothing but the call", async () => {
  const got = await once_({});
  assert.equal(got.code, 0, got.out);
  assert.equal(got.err, "");
  assert.deepEqual(got.called, ["erasing", "urgent", "well"]);
  for (const call of got.calls) {
    assert.deepEqual([call.method, call.body, Object.keys(call.headers).sort()], ["GET", "", ["accept", "host"]]);
  }
  assert.equal(got.out.trim().split("\n").sort().join(), ["backend", "call_erasing", "call_urgent", "call_well", "disk",
    "erasing", "log", "memory", "postgres", "ready", "redis", "restarts", "urgent"].map((name) => `${name} ok`).join());
  assert.doesNotMatch(got.argv, /secret/);
  // Both commands run inside the server's container under their own limit, one after the other.
  assert.match(got.argv, /exec yaarian-server-backend-1 timeout -k 2 12 node dist\/staff\/waiting\.js\n(.*\n)*.*exec yaarian-server-backend-1 timeout -k 2 10 node dist\/safety\/erase\/main\.js check\n/);
});

// name, what differs, the lines that say `not ok` apart from the call's own; the address they belong to stays away.
const backend = "yaarian-server-backend-1";
const NOT_OK: [string, World, string[], Address][] = [
  ["readyz answers 503", { ready: 503 }, ["ready"], "well"],
  ["postgres stopped", { files: { "yaarian-server-postgres-1": state("exited") } }, ["postgres"], "well"],
  ["redis unhealthy", { files: { "yaarian-server-redis-1": state("running", "unhealthy") } }, ["redis"], "well"],
  ["no backend container", { files: { [`${backend}.code`]: "1" } }, ["backend", "restarts"], "well"],
  ["restarted lately", { files: { [backend]: state("running", "healthy", 1, 590) } }, ["restarts"], "well"],
  ["disk at 80 %", { files: { df: df(80) } }, ["disk"], "well"],
  ["df fails", { files: { "df.code": "1" } }, ["disk"], "well"],
  ["no docker root", { files: { "info.code": "1" } }, ["disk"], "well"],
  ["255 MB available", { files: { free: free(255) } }, ["memory"], "well"],
  ["free says nonsense", { files: { free: free("x[$(echo marked)]") } }, ["memory"], "well"],
  ["a higher memory limit set", { env: { YAARIAN_LOOK_MIN_MEMORY_MB: "257" } }, ["memory"], "well"],
  ...WORDS.map((word): [string, World, string[], Address] =>
    [`${word} in the log`, { files: { logs: `{"error":"${word}"}\n` } }, ["log"], "well"]),
  ["a bare word on the log's stderr", { files: { "logs.err": "startup_failed\n" } }, ["log"], "well"],
  ["internal four times", { files: { logs: '{"error":"internal"}\n'.repeat(4) } }, ["log"], "well"],
  ["docker logs fails", { files: { "logs.code": "1" } }, ["log"], "well"],
  ["a report about the reader", { files: { urgent: GOOD_URGENT.replace("about_reader=0", "about_reader=1") } }, ["urgent"], "urgent"],
  ["0 without a line", { files: { urgent: "" } }, ["urgent"], "urgent"],
  ["half a line", { files: { urgent: "urgent_unopened=0 oldest_h" } }, ["urgent"], "urgent"],
  ["1 with its line", { files: { urgent: "urgent_unopened=1 oldest_hours=2 about_reader=0 result=waiting\n", "urgent.code": "1" } }, ["urgent"], "urgent"],
  ["2 with a word", { files: { urgent: "", "urgent.err": "look_failed\n", "urgent.code": "2" } }, ["urgent"], "urgent"],
  ["the inner timeout", { files: { urgent: `${GOOD_URGENT}\n`, "urgent.code": "124" } }, ["urgent"], "urgent"],
  ["erasing late", { files: { erase: "erasing=all\nresult=late\n", "erase.code": "1" } }, ["erasing"], "erasing"],
  ["erase check without its result", { files: { erase: "erasing=off\n" } }, ["erasing"], "erasing"],
];

test("each thing not well keeps its own address away, and no other", async () => {
  for (const [name, world, bad, address] of NOT_OK) {
    const got = await once_(world);
    assert.deepEqual([got.code, got.err], [1, ""], name);
    assert.deepEqual(got.bad, [...bad, `call_${address}`].sort(), name);
    assert.deepEqual(got.called, ADDRESSES.filter((other) => other !== address).sort(), name);
  }
});

test("what still counts as well", async () => {
  for (const world of [
    { files: { [backend]: state("running", "healthy", 3, 610) } },
    { files: { [backend]: state("running", "healthy", 0, 5) } },
    { files: { "urgent.err": "a word\n" } },
    // Only the words as the server says them count, not a route or another line that holds one.
    { files: { logs: '{"method":"POST","route":"/internal/livekit","status":204}\n'.repeat(4) } },
  ]) assert.equal((await once_(world)).code, 0, JSON.stringify(world));
});

test("a service that hangs, fails or is away, and an unset address: the others are still called", async () => {
  for (const [world, address] of [
    [{ service: { well: "hang" } }, "well"], [{ service: { urgent: 500 } }, "urgent"],
    [{ service: { erasing: "away" } }, "erasing"], [{ service: { well: 302 } }, "well"],
    [{ env: { YAARIAN_LOOK_URGENT_URL: "" } }, "urgent"],
  ] as [World, Address][]) {
    const got = await once_(world);
    assert.deepEqual([got.code, got.err, got.bad], [1, "", [`call_${address}`]], JSON.stringify(world));
    for (const other of ADDRESSES.filter((name) => name !== address)) assert.ok(got.called.includes(other), other);
    assert.ok(got.seconds < 45);
  }
});

test("docker that hangs and /readyz that hangs: the look ends in time and calls only what it could see", async () => {
  const hung = Object.fromEntries(Object.keys(allWell()).filter((key) => !["df", "free"].includes(key))
    .map((key) => [`${key}.wait`, "60"]));
  for (const [world, bad, called] of [
    [{ files: hung }, ["backend", "call_erasing", "call_urgent", "call_well", "disk", "erasing", "log", "postgres", "redis", "restarts", "urgent"], []],
    [{ ready: "hang" }, ["call_well", "ready"], ["erasing", "urgent"]],
  ] as [World, string[], Address[]][]) {
    const got = await once_(world);
    assert.deepEqual([got.code, got.err, got.bad, got.called], [1, "", bad, called]);
    assert.ok(got.seconds < 45, `${got.seconds} s`);
  }
});

test("nothing of a log, an answer or an address is said or sent", async () => {
  const marked = "MARKED-value startup_failed MARKED\n";
  const got = await once_({ files: {
    logs: marked, "logs.err": marked, urgent: marked, "urgent.err": marked, erase: marked, "erase.err": marked,
    [backend]: marked, info: marked, df: marked, free: marked,
  } });
  assert.equal(got.code, 1);
  assert.doesNotMatch(`${got.out}${got.err}${JSON.stringify(got.calls)}`, /MARKED|secret-|127\.0\.0\.1/);
});

test("a second look started meanwhile ends at once and calls nothing", async () => {
  const set = await look({ files: { "urgent.wait": "3" } });
  const first = set.start();
  await Promise.race([once(first.child.stdout, "data"), first.done]);
  const second = await set.start().done;
  assert.deepEqual([second.code, second.out, second.err], [1, "lock not ok\n", ""]);
  assert.ok(second.seconds < 2);
  assert.equal((await first.done).code, 0);
  assert.deepEqual(set.called(), ["erasing", "urgent", "well"]);
  set.close();
});
