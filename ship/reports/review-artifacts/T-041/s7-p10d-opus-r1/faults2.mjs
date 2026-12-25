// One deliberate fault at a time in the scratch copy, each with a jest cache folder of its own; only the branch's tests.
// Usage: node faults2.mjs GROUP
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "copies/app/apps/mobile");
const MIC = "src/practice/microphone.ts";
const MEET = "src/practice/meeting.ts";
const M = "src/practice/answerMachine.ts";
const VIEW = "src/ui/PracticeCard.tsx";
const CARD = "src/viewmodel/practiceCard.ts";
const ASK = "src/viewmodel/practiceAsk.ts";
const SCOPE = "src/practice/practiceScope.ts";
const FORGET = "        if (asking === question) asking = null;\n        answer(false);";
const SENTENCE = "            {view.noMicrophone === null ? null : <Text>{view.noMicrophone}</Text>}\n";

const groups = {
  mic: ["__tests__/practice(Microphone|OpenPoints|Scope|Meeting)", [
    ["m-front-keeps", MIC, "      asking = null;\n      for", "      for"],
    ["m-limit-keeps", MIC, FORGET, "        answer(false);"],
    ["m-limit-forgets-any", MIC, FORGET, "        asking = null;\n        answer(false);"],
    ["m-end-forgets-any", MIC, "          if (asking === question) asking = null;\n        });", "          asking = null;\n        });"],
    ["m-front-no-grace", MIC, "stopBack = setTimer(() => answer(false), MICROPHONE_BACK_MS);", "answer(false);"],
    ["m-front-tells-nobody", MIC, "      for (const cameBack of waiting) cameBack();\n", ""],
    ["m-front-tells-first-only", MIC, "for (const cameBack of waiting) cameBack();", "waiting[0]?.();"],
    ["m-waiting-kept", MIC, "        waiting = waiting.filter((other) => other !== cameBack);\n", ""],
    ["m-back-timer-kept", MIC, "        stopLimit();\n        stopBack();", "        stopLimit();"],
    ["m-grace-20s", MIC, "MICROPHONE_BACK_MS = 2_000", "MICROPHONE_BACK_MS = 20_000"],
    ["m-front-not-wired", MEET, "      microphone.front();\n", ""],
  ]],
  machine: ["__tests__/practice(Answer|OpenPoints|Meeting|Trunk)", [
    ["s-no-lost", M, "yes?.step !== \"joining\" ? had.requestId : null;", "yes?.step !== \"joining\" ? null : null;"],
    ["s-joined-too", M, "had?.step === \"joining\" && input.type !== \"joined\" &&", "had?.step === \"joining\" &&"],
    ["s-not-told", M, "const word: string | null = input.type === \"accepted\" ? input.requestId : told ? input.request.id : null;", "const word: string | null = input.type === \"accepted\" ? input.requestId : told ? null : null;"],
    ["s-my-own-too", M, "input.request.status === \"accepted\" && input.request.recipient === state.me;", "input.request.status === \"accepted\";"],
    ["s-any-end", M, "\"request\" in input && input.request.status === \"accepted\" &&", "\"request\" in input && input.request.status !== \"pending\" &&"],
    ["s-accepted-after-cancel", M, "input.type === \"accepted\" ? input.requestId : told", "told"],
    ["s-while-joining", M, "word !== null && !(yes?.requestId === word && yes.step === \"joining\") ? word : null", "word"],
    ["s-front-only", M, "Object.keys(state.known).filter((other) => other !== id);", "Object.keys(state.known).filter((other) => other === state.shownId);"],
    ["s-old-word-enough", M, "outdate(all, other, input.now), state)", "outdate(all, other, -Infinity), state)"],
    ["m-front-no-list", M, "{ ...outdate(state, id, now), reads: 0 } : state, { type: \"readList\" });", "{ ...outdate(state, id, now), reads: 0 } : state, ...(over ? [] : [{ type: \"readList\" } as const]));"],
  ]],
  screen: ["__tests__/practice(Card|Ask|Scope)", [
    ["v-under-the-answers", VIEW, [[SENTENCE, ""], ["onPress={() => model.notNow(requestId)} quiet />\n", "onPress={() => model.notNow(requestId)} quiet />\n          {view.kind !== \"card\" || view.noMicrophone === null ? null : <Text>{view.noMicrophone}</Text>}\n"]]],
    ["v-twice", VIEW, SENTENCE, SENTENCE + SENTENCE],
    ["v-not-drawn", VIEW, SENTENCE, ""],
    ["c-second-not-anew", CARD, "of.inCall, of.noMicrophone]", "of.inCall]"],
    ["c-said-once", CARD, "    said.delete(`microphone:${requestId}`);\n", ""],
    ["c-listeners-not-told", CARD, "    for (const listener of listeners) listener();\n  };\n  /** The yes", "  };\n  /** The yes"],
    ["p-no-key-is-sent", ASK, "door.ask(choice) ? \"sent\" : \"failed\"", "(door.ask(choice), \"sent\")"],
    ["s-two-questions", SCOPE, "createMeeting(asker, answer, own, microphone);",
      "createMeeting(asker, answer, own, microphone);\n    const other = createMicrophone({ request: () => calls.requestMicrophone(), inBackground: () => AppState.currentState === \"background\", setTimer });\n    Object.assign(meeting.session.answer, { microphone: other });"],
  ]],
};

const [tests, faults] = groups[process.argv[2]];
let missed = 0;
for (const [id, file, from, to] of faults) {
  const path = join(app, file);
  const good = readFileSync(path, "utf8");
  const bad = (Array.isArray(from) ? from : [[from, to]]).reduce((all, [a, b]) => {
    if (all.split(a).length !== 2) throw new Error(`${id}: not exactly once: ${a}`);
    return all.replace(a, () => b);
  }, good);
  const cache = join(here, "cache", id);
  cpSync(join(here, "cache/copy"), cache, { recursive: true });
  try {
    writeFileSync(path, bad);
    const { stdout, stderr } = spawnSync(join(here, "../../projects/yaarian/node_modules/.bin/jest"),
      [`--cacheDirectory=${cache}`, "--maxWorkers=4", tests], { cwd: app, encoding: "utf8" });
    const out = stdout + stderr;
    const red = [...new Set([...out.matchAll(/● (.+)/g)].map((m) => m[1].trim()))];
    if (red.length === 0) missed += 1;
    process.stdout.write(`${red.length > 0 ? "noticed" : "MISSED "} ${id} [${/^Tests:.*$/m.exec(out)?.[0] ?? "no tally"}] ${(red[0] ?? "").slice(0, 130)}\n`);
  } finally {
    writeFileSync(path, good);
  }
}
process.stdout.write(`${process.argv[2]}: ${faults.length} faults, ${missed} missed\n`);
