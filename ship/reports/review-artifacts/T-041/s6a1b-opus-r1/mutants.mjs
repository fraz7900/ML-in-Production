// Reviewer's deliberate faults (Opus r1). Each gets its own copy of src, two at a time.
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const base = join(here, "ws/services/backend");
const bin = join(here, "../../projects/yaarian/node_modules/.bin/vitest");
const R = "talk/routes.ts";
const V = "talk/view.ts";
const MUTANTS = [
  ["control-held-told", R, "if (!made.held) deliver", "deliver"],
  ["held-of-other-locked", R, "AND recipient = $1 AND NOT held)", "AND recipient = $1)"],
  ["ttl-fixed", R, "config.TALK_REQUEST_TTL_SECONDS, decision", "60, decision"],
  ["ended-told-before-commit", V, "deliver(row.held ? [row.requester] : [row.requester, row.recipient],\n    (account) => delivery.event([account], { type: \"talk.request.updated\", request }));",
    "for (const account of row.held ? [row.requester] : [row.requester, row.recipient]) void delivery.event([account], { type: \"talk.request.updated\", request });"],
  ["received-before-commit", R, "deliver([ask.to], (account) => delivery.event([account], { type: \"talk.request.received\", request }))",
    "void delivery.event([ask.to], { type: \"talk.request.received\", request })"],
  ["early-repeat-dropped", R, "return decision.kind === \"repeat\" ? storedRequest(db, decision.requestId) : undefined;", "return undefined as Awaited<ReturnType<typeof storedRequest>> | undefined;"],
  ["fault-commits", R, "new HttpError(503, \"internal\", false,", "new HttpError(503, \"internal\", true,"],
  ["call-id-lost", R, "SELECT r.*, c.id AS call_id FROM talk_requests r LEFT JOIN calls c ON c.talk_request_id = r.id", "SELECT r.*, NULL AS call_id FROM talk_requests r"],
  ["accepted-shown-closed", V, "[\"pending\", \"accepted\", \"cancelled\"]", "[\"pending\", \"cancelled\"]"],
  ["cancelled-shown-closed", V, "[\"pending\", \"accepted\", \"cancelled\"]", "[\"pending\", \"accepted\"]"],
  ["rate-after-early", R, "await rate.check(\"talkRequests\", session.accountId);", ""],
  ["early-snapshot-dropped", R, "await snapshot(pool, (db) => early(db, ask, services))\n      ?? await", "await"],
];

const runOne = (root) => new Promise((resolve) => execFile(bin, ["run", "--root", root, "--maxWorkers=1", "--fsModuleCache=false", "src/talk/routes.test.ts"],
  { timeout: 170_000, maxBuffer: 1 << 26 }, (error, stdout) => resolve({ failed: Boolean(error), stdout })));

async function one([name, file, from, to]) {
  const root = join(here, "mut", name, "services/backend");
  await mkdir(root, { recursive: true });
  await cp(join(base, "src"), join(root, "src"), { recursive: true, force: true });
  await cp(join(base, "migrations"), join(root, "migrations"), { recursive: true, force: true });
  await cp(join(base, "vitest.config.ts"), join(root, "vitest.config.ts"));
  await cp(join(base, "package.json"), join(root, "package.json"));
  await cp(join(base, "node_modules"), join(root, "node_modules"), { recursive: true, verbatimSymlinks: true });
  await symlink(join(here, "../../projects/yaarian/node_modules"), join(here, "mut", name, "node_modules")).catch(() => undefined);
  const path = join(root, "src", file);
  const source = await readFile(path, "utf8");
  if (source.split(from).length !== 2) return `${name}: NOT APPLIED (${source.split(from).length - 1})`;
  await writeFile(path, source.replace(from, () => to));
  const { failed, stdout } = await runOne(root);
  const tests = [...stdout.matchAll(/FAIL .*? > (.*)/g)].map((found) => found[1]);
  const summary = /Tests .*/.exec(stdout.replace(/\u001b\[[0-9;]*m/g, ""))?.[0];
  return `${name}: ${failed ? "RED" : "GREEN (survives)"} | ${summary} | ${[...new Set(tests)].join(" ; ").slice(0, 300)}`;
}

const wanted = process.argv.slice(2);
const queue = MUTANTS.filter(([name]) => !wanted.length || wanted.includes(name));
await Promise.all([1, 2, 3].map(async () => { for (let next = queue.shift(); next; next = queue.shift()) console.log(await one(next)); }));
