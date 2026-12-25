// One deliberate fault at a time in the scratch copy, each with a jest cache folder of its own. Usage: node faults.mjs GROUP
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "copies/app/apps/mobile");
const jest = join(here, "../../projects/yaarian/node_modules/.bin/jest");
const MIC = "src/practice/microphone.ts";
const CARD = "src/viewmodel/practiceCard.ts";
const VIEW = "src/ui/PracticeCard.tsx";
const ASK = "src/viewmodel/practiceAsk.ts";
const PART = "src/ui/PracticePart.tsx";
const SCOPE = "src/practice/practiceScope.ts";
const MEET = "src/practice/meeting.ts";
const CALL = "src/calls/callRuntime.ts";
const M = "src/practice/answerMachine.ts";
const RUN = "src/practice/AnswerRuntime.ts";
const SCREENS = "__tests__/(practice(Card|Microphone|Ask|Scope|Meeting|Texts)|callRuntime|signedInAppPractice)";
const ANSWER = "__tests__/(practiceAnswer|practiceMeeting|practiceScope|practiceCard)";

const groups = {
  mic: [SCREENS, [
    ["a-background-asks", MIC, "if (inBackground()) return Promise.resolve(false);", ""],
    ["a-no-limit", MIC, "setTimer(() => done(false), MICROPHONE_WAIT_MS)", "setTimer(() => undefined, MICROPHONE_WAIT_MS)"],
    ["a-limit-is-yes", MIC, "done(false), MICROPHONE_WAIT_MS", "done(true), MICROPHONE_WAIT_MS"],
    ["a-one-question-each", MIC, "if (asking === null) {", "{"],
    ["a-failure-is-yes", MIC, "() => false)", "() => true)"],
    ["a-question-kept", MIC, "          asking = null;", "          void 0;"],
    ["a-timer-kept", MIC, "        stop();\n", ""],
    ["s-background-ignored", SCOPE, `AppState.currentState === "background"`, "false"],
    ["s-answer-not-asked", MEET, "subscribe, microphone },", "subscribe, microphone: () => Promise.resolve(true) },"],
    ["s-two-questions", SCOPE, "createMeeting(asker, answer, own, microphone);",
      "createMeeting(asker, answer, own, microphone);\n    const other = createMicrophone({ request: () => calls.requestMicrophone(), inBackground: () => AppState.currentState === \"background\", setTimer });\n    Object.assign(meeting.session.answer, { microphone: other });"],
    ["s-always-granted", CALL, "requestMicrophone: () => native.capture.requestPermission()", `requestMicrophone: () => Promise.resolve("granted" as const)`],
  ]],
  card: [SCREENS, [
    ["c-two-taps", CARD, "if (asking || !answered(requestId)) return;", "if (!answered(requestId)) return;"],
    ["c-late-yes", CARD, "    if (place !== tappedAt) return;\n", ""],
    ["c-same-id-enough", CARD, "if (place !== tappedAt) return;", "if (cardId(view) !== requestId) return;"],
    ["c-unmounted-yes", CARD, "        unsubscribe();\n        guard(null);", "        unsubscribe();\n        stopGuard();\n        ready = false;"],
    ["c-failure-is-yes", CARD, "door.microphone().catch(() => false)", "door.microphone().catch(() => true)"],
    ["c-said-once", CARD, "    said.delete(`microphone:${requestId}`);\n", ""],
    ["c-second-tap-silent", CARD, "spoken: MICROPHONE_TEXT, spokenNumber: (spokenNumber += 1)", "spoken: MICROPHONE_TEXT, spokenNumber"],
    ["c-second-not-anew", CARD, "of.inCall, of.noMicrophone]", "of.inCall]"],
    ["c-every-card-refused", CARD, "refused === card.id ?", "refused !== null ?"],
    ["c-never-again", CARD, "    asking = false;\n    if", "    if"],
    ["c-not-said", CARD, "...(drawn.noMicrophone === null ? [] : [[\"microphone\", drawn.noMicrophone] as [string, string]]),", ""],
    ["c-first-second-open", CARD, "if (asking || !answered(requestId)) return;", "if (asking || cardId(view) !== requestId) return;"],
    ["c-listeners-not-told", CARD, "    for (const listener of listeners) listener();\n  };\n  /** The yes", "  };\n  /** The yes"],
    ["c-text-not-drawn", VIEW, "{view.kind !== \"card\" || view.noMicrophone === null ? null : <Text>{view.noMicrophone}</Text>}", ""],
    ["c-text-above-answers", VIEW, "          <CardButton label={YES_BUTTON}", "          {view.kind !== \"card\" || view.noMicrophone === null ? null : <Text> </Text>}\n          <CardButton label={YES_BUTTON}"],
  ]],
  ask: [SCREENS, [
    ["p-denied-goes", ASK, "        if (!allowed) return \"denied\";\n", ""],
    ["p-left-goes", ASK, "        if (left) return \"nothing\";\n", ""],
    ["p-left-says-denied", ASK, "if (left) return \"nothing\";", "if (left) return \"denied\";"],
    ["p-two-taps", ASK, "if (busy) return \"nothing\";", ""],
    ["p-busy-for-ever", ASK, "        busy = false;", "        void 0;"],
    ["p-failure-is-yes", ASK, "door.microphone().catch(() => false)", "door.microphone().catch(() => true)"],
    ["p-no-key-is-sent", ASK, "door.ask(choice) ? \"sent\" : \"nothing\"", "(door.ask(choice), \"sent\")"],
    ["p-choices-lost", PART, "    else setPicked(NOTHING_PICKED);", "    setPicked(NOTHING_PICKED);"],
    ["p-not-announced", PART, "    if (tapped === \"denied\") AccessibilityInfo.announceForAccessibility(MICROPHONE_TEXT);\n    else setPicked", "    if (tapped !== \"denied\") setPicked"],
    ["p-sentence-stays", PART, "setDenied(tapped === \"denied\");", "if (tapped === \"denied\") setDenied(true);"],
    ["p-not-drawn", PART, "{denied ? <Text>{MICROPHONE_TEXT}</Text> : null}", ""],
  ]],
  machine: [ANSWER, [
    ["m-old-rule", M, "const comes = inSight(state) === id && inSight(before) !== id;", "const comes = before.shownId !== id;"],
    ["m-no-409-exception", M, "return comes && !justRead &&", "return comes &&"],
    ["m-409-exception-stays", M, "state.yes.inCall === id && before.yes.inCall !== id;", "state.yes.inCall === id;"],
    ["m-list-exception-gone", M, " && before.known[id] !== undefined && left(state, id, now) <= 0;", " && left(state, id, now) <= 0;"],
    ["m-uncovered-any-age", M, "before.known[id] !== undefined && left(state, id, now) <= 0;", "before.known[id] !== undefined;"],
    ["m-uncovered-20s-late", M, "before.known[id] !== undefined && left(state, id, now) <= 0;", "before.known[id] !== undefined && left(state, id, now) <= -20_000;"],
    ["m-front-as-before", M, "return to(over ? { ...outdate(state, id, now), reads: 0 } : state, { type: \"readList\" });", "return to(state, { type: \"readList\" });"],
    ["m-front-count-goes-on", M, "{ ...outdate(state, id, now), reads: 0 }", "outdate(state, id, now)"],
    ["m-front-any-age", M, "const over = id !== null && left(state, id, now) <= 0;", "const over = id !== null;"],
    ["m-front-no-list", M, "{ ...outdate(state, id, now), reads: 0 } : state, { type: \"readList\" });", "{ ...outdate(state, id, now), reads: 0 } : state, ...(over ? [] : [{ type: \"readList\" } as const]));"],
    ["m-next-count-goes-on", M, "if (id !== before.shownId) state = { ...state, reads: 0 };", ""],
    ["m-outdate-in-future", M, "[id]: now } });\n\n/**\n * Whether", "[id]: now + 1 } });\n\n/**\n * Whether"],
  ]],
  old: ["__tests__/(practiceAnswer|practiceCard)", [
    ["o-only-front-stale", M, "Object.keys(state.known).map((id) => [id, now])", "Object.keys(state.known).filter((id) => id === state.shownId).map((id) => [id, now])"],
    ["o-no-timer-after-409", M, `one.type === "setTimer" && one.timer === "card");`, `one.type === "setTimer" && one.timer === "card") || (state.yes.inCall === id && before.yes.inCall !== id);`],
    ["o-stale-waits-to-end", M, "since === undefined ? toEnd(state, id, now) : READ_AGAIN_MS", "toEnd(state, id, now)"],
    ["o-reads-not-reset-call", M, "reads: back ? 0 : state.reads", "reads: state.reads"],
    ["o-more-two-lines", VIEW, "<Text numberOfLines={1} accessible", "<Text accessible"],
    ["o-age-from-last-end", RUN, "void (hadSince.has(callId) || hadSince.set(callId, deps.now()))", "void hadSince.set(callId, deps.now())"],
    ["o-second-round-old", RUN, "onTheWay.has(id) && young(id)", "onTheWay.has(id)"],
  ]],
  // The driver must be able to see 2501 and 2503: it is run with the old rules.
  driver: ["__tests__/random2", [
    ["d-old-rule", M, "const comes = inSight(state) === id && inSight(before) !== id;", "const comes = before.shownId !== id;"],
    ["d-front-as-before", M, "return to(over ? { ...outdate(state, id, now), reads: 0 } : state, { type: \"readList\" });", "return to(state, { type: \"readList\" });"],
    ["d-late-yes", CARD, "    if (place !== tappedAt) return;\n", ""],
  ]],
  // A trial repair of the question that is never answered.
  repair: [`${SCREENS}|__tests__/mic`, [
    ["f-forget-after-limit", MIC, [
      ["      asking = request()", "      const mine: Promise<boolean> = request()"],
      ["          asking = null;\n        });", "          if (asking === mine) asking = null;\n        });\n      asking = mine;"],
      ["setTimer(() => done(false), MICROPHONE_WAIT_MS)", "setTimer(() => {\n        asking = null;\n        done(false);\n      }, MICROPHONE_WAIT_MS)"],
    ]],
  ]],
};

const name = process.argv[2];
const [tests, faults] = groups[name];
let missed = 0;
for (const [id, file, from, to] of faults) {
  const path = join(app, file);
  const good = readFileSync(path, "utf8");
  const pairs = Array.isArray(from) ? from : [[from, to]];
  let bad = good;
  for (const [a, b] of pairs) {
    if (bad.split(a).length !== 2) throw new Error(`${id}: not exactly once: ${a}`);
    bad = bad.replace(a, () => b);
  }
  const cache = join(here, "cache", id);
  cpSync(join(here, "cache/copy"), cache, { recursive: true });
  try {
    writeFileSync(path, bad);
    const { stdout, stderr } = spawnSync(jest, [`--cacheDirectory=${cache}`, "--maxWorkers=4", tests], {
      cwd: app, encoding: "utf8", env: { ...process.env, RUNS: process.env.RUNS ?? "400", SEED: process.env.SEED ?? "300001" },
    });
    const out = stdout + stderr;
    const red = [...new Set([...out.matchAll(/● (.+)/g)].map((m) => m[1].trim()))];
    const extra = name === "driver" ? out.split("\n").filter((line) => /^[a-z].*: \d+ \(/.test(line)).join(" / ") : "";
    const tally = /^Tests:.*$/m.exec(out)?.[0] ?? "no tally";
    if (red.length === 0) missed += 1;
    process.stdout.write(`${red.length > 0 ? "noticed" : "MISSED "} ${id} [${tally}] ${extra || (red[0] ?? "").slice(0, 140)}\n`);
    if (name === "repair") process.stdout.write(`${red.join("\n")}\n`);
  } finally {
    writeFileSync(path, good);
  }
}
process.stdout.write(`${name}: ${faults.length} faults, ${missed} missed\n`);
