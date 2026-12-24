// Deliberate faults in the S6-0 contract, each in its own fresh copy of packages/shared (no shared transform cache).
// Run from the worktree root: node data/t041-s6-0-opus-r1/mutants.mjs
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const yaarian = join(root, "projects/yaarian");
const scratch = join(root, "data/t041-s6-0-opus-r1");
if (!existsSync(join(yaarian, "packages/shared/src/talk.ts"))) throw new Error("run from the worktree root");
mkdirSync(join(scratch, "copies"), { recursive: true });
const base = mkdtempSync(join(scratch, "copies/run-"));
symlinkSync(join(yaarian, "node_modules"), join(base, "node_modules"));
cpSync(join(yaarian, "tsconfig.base.json"), join(base, "tsconfig.base.json"));
mkdirSync(join(base, "packages"));

const reach = `        [!facts.otherReachable, "not_reachable"],\n`;
const reachAccept = `        [!facts.otherReachable, "not_reachable"],\n`;
const nth = (text, find, n, replace) => {
  let at = -1;
  for (let i = 0; i < n; i += 1) at = text.indexOf(find, at + 1);
  if (at < 0) throw new Error(`not found: ${find}`);
  return text.slice(0, at) + replace + text.slice(at + find.length);
};
const busy = `        [facts.eitherInLiveCall, "busy"],\n`;
const pairLine = `        ...pairChecks(facts),\n`;
const moveAfter = (text, n) => nth(nth(text, reach, n, ""), busy, n, busy + reachAccept);
const moveBefore = (text, n) => nth(nth(text, reach, n, ""), pairLine, n, reachAccept + pairLine);

const mutants = [
  ["none (control)", "talk.ts", (t) => t],
  ["request: check left out", "talk.ts", (t) => nth(t, reach, 1, "")],
  ["accept: check left out", "talk.ts", (t) => nth(t, reach, 2, "")],
  ["request: not_reachable after busy", "talk.ts", (t) => moveAfter(t, 1)],
  ["accept: not_reachable after busy", "talk.ts", (t) => moveAfter(t, 2)],
  ["request: not_reachable before the pair checks", "talk.ts", (t) => moveBefore(t, 1)],
  ["accept: not_reachable before the pair checks", "talk.ts", (t) => moveBefore(t, 2)],
  ["accept: not_reachable before not_recipient", "talk.ts",
    (t) => nth(nth(t, reach, 2, ""), `        [!facts.actorIsRecipient, "not_recipient"],\n`, 1, reach + `        [!facts.actorIsRecipient, "not_recipient"],\n`)],
  ["request: fact optional", "talk.ts", (t) => nth(t, "otherReachable: z.boolean(),", 1, "otherReachable: z.boolean().optional(),")],
  ["accept: fact optional", "talk.ts", (t) => nth(t, "otherReachable: z.boolean(),", 2, "otherReachable: z.boolean().optional(),")],
  ["request: wrong polarity", "talk.ts", (t) => nth(t, reach, 1, reach.replace("!", ""))],
  ["request: reason not_reachable swapped for blocked", "talk.ts", (t) => nth(t, reach, 1, reach.replace("not_reachable", "blocked"))],
  ["refusal code: a sixth word 'busy'", "talk.ts", (t) => nth(t, `"day_limit", "person_limit"]`, 1, `"day_limit", "person_limit", "busy"]`)],
  ["refusal code: a word missing", "talk.ts", (t) => nth(t, `, "person_limit"]`, 1, `]`)],
  ["own state: not strict", "talk.ts", (t) => nth(t, "PracticeOwnState = z.strictObject", 1, "PracticeOwnState = z.object")],
  ["own state: a fourth value", "talk.ts", (t) => nth(t, `["ready", "practice_off", "email_not_confirmed"]`, 1, `["ready", "practice_off", "email_not_confirmed", "barred"]`)],
  ["events: received not strict", "signaling.ts", (t) => nth(t, `z.strictObject({ ...envelope, type: z.literal("talk.request.received")`, 1, `z.object({ ...envelope, type: z.literal("talk.request.received")`)],
  ["events: updated left out of the union", "signaling.ts", (t) => nth(t, `  z.strictObject({ ...envelope, type: z.literal("talk.request.updated"), request: TalkRequest }),\n`, 1, "")],
  ["events: updated left out of the list", "signaling.ts", (t) => nth(t, `  "talk.request.updated",\n`, 1, "")],
  ["events: talk.* left out of v2 only", "signaling.ts", (t) => nth(t, ".map((event) => event.extend({ v: v2 }));", 1, `.filter((event) => !event.shape.type.value.startsWith("talk.")).map((event) => event.extend({ v: v2 }));`)],
  ["events: talk.* left out of v3 only", "signaling.ts", (t) => nth(t, ".map((event) => event.extend({ v: v3 }));", 1, `.filter((event) => !event.shape.type.value.startsWith("talk.")).map((event) => event.extend({ v: v3 }));`)],
];

const rows = mutants.map(([name, file, change], index) => {
  const copy = join(base, "packages", `m${index}`);
  cpSync(join(yaarian, "packages/shared"), copy, { recursive: true, filter: (path) => !/\/(dist|node_modules)$/.test(path) });
  const path = join(copy, "src", file);
  const before = readFileSync(path, "utf8");
  const after = change(before);
  if (index > 0 && after === before) throw new Error(`not applied: ${name}`);
  writeFileSync(path, after);
  const run = spawnSync(join(yaarian, "node_modules/.bin/vitest"), ["run", "--root", copy], { encoding: "utf8" });
  const output = `${run.stdout}${run.stderr}`;
  const failed = [...new Set(output.match(/FAIL .*/g) ?? [])].map((line) => line.trim().slice(0, 150));
  const total = output.match(/Tests .*/)?.[0].trim() ?? "NO TEST LINE";
  return { name, result: run.status === 0 ? "GREEN (not noticed)" : "red", total, failed: failed.slice(0, 3) };
});
for (const row of rows) {
  process.stdout.write(`${row.result.padEnd(20)} ${row.name}\n    ${row.total}\n${row.failed.map((line) => `    ${line}\n`).join("")}`);
}
