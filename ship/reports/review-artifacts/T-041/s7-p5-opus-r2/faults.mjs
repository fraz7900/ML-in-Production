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
  
  "block-forgets-others": [[M, "blocked: [...gone.blocked, input.accountId]", "blocked: [input.accountId]"]],
  "card-while-ringing": [[M, 'slot !== "free" || shownId', 'slot === "talking" || shownId']],
  // P5b1
  "join-beside-ringing": [[Y, 'if (slot !== "free") return waitForSlot', 'if (slot === "talking") return waitForSlot']],
  "limit-9s": [[Y, "ANSWER_LIMIT_MS = 10_000", "ANSWER_LIMIT_MS = 9_000"]],
  "slot-limit-60s": [[Y, "SLOT_WAIT_MS = 10_000", "SLOT_WAIT_MS = 60_000"]],
  "limit-ignored-while-reading": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return step === "sending" ? giveUp(state, answering) : to(state);']],
  "limit-hits-joining": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return open || step === "joining" ? giveUp(state, answering) : to(state);']],
  "limit-overwrites-text": [[Y, "return open ? giveUp(state, answering) : to(state);", 'return open || step === "said" ? giveUp(state, answering) : to(state);']],
  "read-keeps-old-pauses": [[Y, 'step: "reading", pauses: 0', 'step: "reading"']],
  "read-refusal-ends": [[Y, 'input.failure.kind === "not_found" ? say', '["not_found", "rate_limited", "failed", "unreadable"].includes(input.failure.kind) ? say']],
  "accepted-read-told-open": [[Y, 'if (input.request.status !== "pending" || gone) return say', 'if (input.request.status === "closed" || gone) return say']],
  "late-joined-ignored": [[Y, 'return step === "joining" ? to({ ...state, answering: null }) : to(state);\n    case "joinOver"', 'return answering.joinSent ? to({ ...state, answering: null }) : to(state);\n    case "joinOver"']],
  "close-any-step-joining": [[Y, 'return step === "said" ? to({ ...state, answering: null }) : to(state);', 'return step !== "sending" ? to({ ...state, answering: null }) : to(state);']],
  "refused-word-lost": [[Y, 'word === "practice_off" || word === "email_not_confirmed" ? word : "setup_failed"', "word as Said"]],
  "accept-heard-in-pause": [[Y, 'return step === "sending" && posting ? accepted', 'return step === "sending" ? accepted']],
  // P5b2
  "cancel-closes-text": [[Y, 'if (step === "said") return to(state);', 'if (step === "said") return to({ ...state, answering: null });']],
  "cancel-while-reading-awaits": [[Y, 'step === "sending" && posting ? "await"', 'posting ? "await"']],
  "late-accept-forgotten": [[L, 'return step === "end" ? keep(leaving) : leave(leaving, id, "end", input.view.call.id);', 'return step === "await" || step === "decline" ? leave(leaving, id, "end", input.view.call.id) : keep(leaving);']],
  "late-foreign-accept-stops-decline": [[L, 'return step === "await" ? done(leaving, id) : keep(leaving);\n    case "failed"', 'return done(leaving, id);\n    case "failed"']],
  // Round 2: the fixes
  "r2-slot-anew": [[Y, 'answering.slotWait === "none" ? [timer("slot"', 'true ? [timer("slot"']],
  "r2-slot-over-forgotten": [[Y, 'if (answering.slotWait === "over") return giveUp(state, answering, "end");', ""]],
  "r2-slot-ignored-join-out": [[Y, 'set(state, { ...answering, slotWait: "over" }) : giveUp', "to(state) : giveUp"]],
  "r2-slot-cuts-join": [[Y, 'return joinSent ? set(state, { ...answering, slotWait: "over" }) : giveUp', "return giveUp"]],
  "r2-no-net": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', "return to(state);"]],
  "r2-net-without-end": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', 'return joinSent ? say(state, answering, "setup_failed") : to(state);']],
  "r2-net-always": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', 'return giveUp(state, answering, "end");']],
  "r2-net-18s": [[Y, "JOIN_NET_MS = 25_000", "JOIN_NET_MS = 18_000"]],
  "r2-over-ends": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', 'return step === "joining" ? giveUp(state, answering, "end") : to(state);']],
  "r2-over-any-step": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', 'return say(state, answering, "setup_failed");']],
  "r2-over-ignored": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', "return to(state);"]],
  "r2-joined-ignored": [[Y, 'return step === "joining" ? to({ ...state, answering: null }) : to(state);', "return to(state);"]],
  "r2-refused-any-step": [[Y, 'return step === "joining" ? waitForSlot(state, answering) : to(state);', "return waitForSlot(state, answering);"]],
  "r2-busy-after-join": [[Y, '!answering.joinSent && input.slot === "free";', '(input.slot === "free") !== answering.joinSent;']],
  "r2-gone-ignored": [[Y, '"pending" || gone)', '"pending")']],
  "r2-marker-false-joins": [[Y, "view.acceptedByThisSession !== true", "view.acceptedByThisSession === undefined"]],
  "r2-marker-no-text": [[Y, 'if (view.acceptedByThisSession !== true) return say(state, answering, "setup_failed");', "if (view.acceptedByThisSession !== true) return { state: { ...state, answering: null }, effects: [], over };"]],
  "r2-marker-declines": [[Y, 'if (view.acceptedByThisSession !== true) return say(state, answering, "setup_failed");', "if (view.acceptedByThisSession !== true) return giveUp(state, answering);"]],
  "r2-older-list": [[M, "if (startedAt < state.listedAt) return state;", ""]],
  "r2-equal-list-dropped": [[M, "if (startedAt < state.listedAt) return state;", "if (startedAt <= state.listedAt) return state;"]],
  "r2-listed-not-kept": [[M, "known: Object.fromEntries(kept), listedAt: startedAt }", "known: Object.fromEntries(kept) }"]],
  "r2-blocked-event": [[M, "request.recipient !== state.me || state.blocked.includes(request.requester)", "request.recipient !== state.me"]],
  "r2-blocked-only-event": [[M, "return requests.reduce((all, request) => admit(all", "return requests.reduce((all, request) => admit({ ...all, blocked: [] }"]],
  "r2-cleanup-takes-front-read": [[L, 'if (input.type === "read") return keep(leaving);', ""], [L, 'case "readAfter": {', 'case "read":\n    case "readAfter": {']],
  "r2-front-takes-cleanup-read": [[Y, 'if (input.type === "readAfter") return to(state);', ""], [Y, 'case "read":\n', 'case "read":\n    case "readAfter":\n']],
  "r2-front-read-failure-costs-try": [[L, '(step === "readRequest" ? "readAfter" : step)) return keep', '(step === "readRequest" ? "readAfter" : step) && !(of === "read" && step === "readRequest")) return keep']],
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

const only = process.env.ONLY; // e.g. ONLY=Random: just that test file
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
    testRegex: probes ? ["practiceAnswer.*\\.test\\.ts$", "t041-s7-p5-opus-r2/probes\\.test\\.ts$"] : [`practiceAnswer${only ?? ".*"}\\.test\\.ts$`],
    moduleNameMapper: {
      "^(\\.|\\.\\./src/practice)/(answerMachine|answerYes|answerLeave)$": join(dir, "$2.ts"),
      "^@yaarian/shared$": join(app, "../../packages/shared/dist/index.js"),
      "^@babel/runtime/(.*)$": join(app, "../../node_modules/@babel/runtime/$1"),
    },
  };
  const file = join(dir, `jest${only ?? ""}.config.json`);
  writeFileSync(file, JSON.stringify(config, null, 2));
  const done = spawnSync(jest, ["-c", file, "--ci"], { cwd: app, encoding: "utf8" });
  const out = done.stdout + done.stderr;
  writeFileSync(join(dir, `jest${only ?? ""}.log`), out);
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2)))];
  const ran = /Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN";
  console.log(`${done.status === 0 ? "GREEN" : "red  "} ${name} | ${ran}${failed.length > 0 ? ` | ${failed.slice(0, 8).join(" ; ")}` : ""}`);
}
