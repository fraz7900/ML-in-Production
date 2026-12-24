// My own faults: each writes changed copies of the three files here and runs the slices' own tests against them.
// Usage: node faults.mjs [name ...]     No tracked file is touched.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "../../projects/yaarian/apps/mobile");
const jest = join(here, "../../projects/yaarian/node_modules/.bin/jest");
const files = ["answerMachine", "answerYes", "answerLeave"];
const M = "answerMachine", Y = "answerYes", L = "answerLeave";

const faults = {
  none: [],
  // P5a1
  "sort-newest-first": [[M, "Date.parse(a.createdAt) - Date.parse(b.createdAt)", "Date.parse(b.createdAt) - Date.parse(a.createdAt)"]],
  "more-counts-front": [[M, "Object.keys(known).length - 1", "Object.keys(known).length"]],
  "heardAt-not-max": [[M, "Math.max(heardAt, state.known[id]?.heardAt ?? heardAt)", "heardAt"]],
  "tie-list-event": [[M, "known.heardAt >= startedAt", "known.heardAt > startedAt"]],
  "list-does-not-dismiss-final": [[M, 'if (request.status !== "pending") return dismiss(state, id);', 'if (request.status !== "pending") return { ...state, known: without(state.known, id) };']],
  "block-tie": [[M, "?? -Infinity) >= startedAt", "?? -Infinity) > startedAt"]],
  "block-forgets-others": [[M, "blockedAt: { ...gone.blockedAt, [input.accountId]: now }", "blockedAt: { [input.accountId]: now }"]],
  "card-while-ringing": [[M, 'slot !== "free" || shownId', 'slot === "talking" || shownId']],
  // P5b1
  "join-beside-ringing": [[Y, 'if (slot !== "free") return set(state, { ...answering, joinSent: false }', 'if (slot === "talking") return set(state, { ...answering, joinSent: false }']],
  "limit-9s": [[Y, "ANSWER_LIMIT_MS = 10_000", "ANSWER_LIMIT_MS = 9_000"]],
  "slot-limit-60s": [[Y, "SLOT_WAIT_MS = 10_000", "SLOT_WAIT_MS = 60_000"]],
  "limit-ignored-while-reading": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return step === "sending" ? giveUp(state, answering) : to(state);']],
  "limit-hits-joining": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return open || step === "joining" ? giveUp(state, answering) : to(state);']],
  "limit-overwrites-text": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return open || step === "said" ? giveUp(state, answering) : to(state);']],
  "read-keeps-old-pauses": [[Y, 'step: "reading", pauses: 0', 'step: "reading"']],
  "read-refusal-ends": [[Y, 'input.failure.kind === "not_found" ? say', '["not_found", "rate_limited", "failed", "unreadable"].includes(input.failure.kind) ? say']],
  "accepted-read-told-open": [[Y, 'if (input.request.status !== "pending") return say', 'if (input.request.status === "closed") return say']],
  "late-joined-ignored": [[Y, 'return step === "joining" ? to({ ...state, answering: null }) : to(state);\n    case "close"', 'return answering.joinSent ? to({ ...state, answering: null }) : to(state);\n    case "close"']],
  "close-any-step-joining": [[Y, 'return step === "said" ? to({ ...state, answering: null }) : to(state);', 'return step !== "sending" ? to({ ...state, answering: null }) : to(state);']],
  "refused-word-lost": [[Y, 'word === "practice_off" || word === "email_not_confirmed" ? word : "setup_failed"', "word as Said"]],
  "accept-heard-in-pause": [[Y, 'return step === "sending" && posting ? accepted', 'return step === "sending" ? accepted']],
  // P5b2
  "cancel-closes-text": [[Y, 'if (step === "said") return to(state);', 'if (step === "said") return to({ ...state, answering: null });']],
  "cancel-while-reading-awaits": [[Y, 'step === "sending" && posting ? "await"', 'posting ? "await"']],
  "late-accept-forgotten": [[L, 'return step === "end" ? keep(leaving) : leave(leaving, id, "end", input.view.call.id);', 'return step === "await" || step === "decline" ? leave(leaving, id, "end", input.view.call.id) : keep(leaving);']],
  "late-foreign-accept-stops-decline": [[L, 'return step === "await" ? done(leaving, id) : keep(leaving);\n    case "failed"', 'return done(leaving, id);\n    case "failed"']],
  "read-unreadable-gives-up": [[L, '...(reading ? ["unreadable"] : [])', ""]],
  "decline-unreadable-repeats": [[L, '...(reading ? ["unreadable"] : [])', '"unreadable"']],
  "read-without-call-goes-on": [[L, "return callId === undefined ? done(leaving, id)", "return callId === undefined ? keep(leaving)"]],
  "refused-accept-declines": [[L, 'kind === "conflict" || kind === "refused" || kind === "not_found"', 'kind === "conflict" || kind === "not_found"']],
  "online-only-first": [[L, "return keep(one.leaving, ...all.effects, ...one.effects);", "return keep(one.leaving, ...one.effects);"]],
  "tries-shared-by-steps": [[L, "step, tries: 0, busy", "step, tries: leaving[id]?.tries ?? 0, busy"]],
  "block-while-joining-ends-nothing": [[Y, 'step === "joining" ? "end"', 'step === "joining" && !answering.joinSent ? "end"']],
  "block-during-text-hides-it": [[M, "const left = running?.from === input.accountId", 'const left = running?.from === input.accountId && running.step === "said"\n        ? to({ ...state, yes: { ...state.yes, answering: null } })\n        : running?.from === input.accountId']],
  "online-loses-list": [[M, "return to(cleaned.state, { type: \"readList\" }, ...cleaned.effects);", "return cleaned.effects.length > 0 ? cleaned : to(cleaned.state, { type: \"readList\" });"]],
};

const wanted = process.argv.slice(2);
for (const [name, changes] of Object.entries(faults)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const dir = join(here, "faults", name);
  mkdirSync(dir, { recursive: true });
  for (const file of files) {
    let text = readFileSync(join(app, "src/practice", `${file}.ts`), "utf8");
    for (const [where, from, into] of changes) {
      if (where !== file) continue;
      if (text.split(from).length !== 2) throw new Error(`${name}: the place is not there exactly once`);
      text = text.replace(from, () => into);
    }
    writeFileSync(join(dir, `${file}.ts`), text);
  }
  const probes = name === "none";
  const config = {
    preset: "jest-expo", rootDir: app, roots: [join(app, "__tests__"), here], cacheDirectory: join(here, "cache", name),
    modulePathIgnorePatterns: [join(here, "cache")],
    testRegex: probes ? ["practiceAnswer.*\\.test\\.ts$", "t041-s7-p5-opus-r1/probes\\.test\\.ts$"] : ["practiceAnswer.*\\.test\\.ts$"],
    moduleNameMapper: {
      "^(\\.|\\.\\./src/practice)/(answerMachine|answerYes|answerLeave)$": join(dir, "$2.ts"),
      "^@yaarian/shared$": join(app, "../../packages/shared/dist/index.js"),
      "^@babel/runtime/(.*)$": join(app, "../../node_modules/@babel/runtime/$1"),
    },
  };
  const file = join(dir, "jest.config.json");
  writeFileSync(file, JSON.stringify(config, null, 2));
  const done = spawnSync(jest, ["-c", file, "--ci"], { cwd: app, encoding: "utf8" });
  const out = done.stdout + done.stderr;
  writeFileSync(join(dir, "jest.log"), out);
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2)))];
  const ran = /Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN";
  console.log(`${done.status === 0 ? "GREEN" : "red  "} ${name} | ${ran}${failed.length > 0 ? ` | ${failed.slice(0, 8).join(" ; ")}` : ""}`);
}
