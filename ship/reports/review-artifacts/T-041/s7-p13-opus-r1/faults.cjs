// Own faults of the P13 review: [file under apps/mobile/src, text that is there exactly once, what takes its place].
const j = "practice/askJoiner.ts";
const m = "practice/askMachine.ts";
const r = "practice/PracticeRuntime.ts";

module.exports = {
  ...require("./faults-b.cjs"),
  ...require("./faults-c.cjs"),
  "a-busy-limit-stays": [j, "      attempt.stopBusy?.(); // from here", "      // from here"],
  "a-elsewhere-is-ring": [j, ' || endedReason === "answeredElsewhere") rang = null', ") rang = null"],
  "a-taken-ring-is-ring": [j, 'else if (phase !== "ended" || callId', 'else if (phase === "idle" || callId'],
  "a-finish-keeps-timer": [j, "      attempt.again = null;\n      stopNext();\n", "      attempt.again = null;\n"],
  "a-finish-keeps-reads": [j, "      stopLimit();\n      drop();\n", "      stopLimit();\n"],
  "a-failure-while-other-out": [j, "          if (!refused && out.size > 0) return; // another one is still out\n", ""],
  "a-refusal-waits-for-others": [j, "if (!refused && out.size > 0) return;", "if (out.size > 0) return;"],
  "a-again-keeps-reads": [j, "    attempt.again = () => {\n      drop();\n", "    attempt.again = () => {\n"],
  "a-stop-keeps-reads": [j, '    attempt.abort.signal.addEventListener("abort", drop);\n', ""],
  "a-unsure-unreadable-too": [m, 'phase === "unsure" && state.unsureWhy !== "unreadable" ?', 'phase === "unsure" ?'],
  "a-unsure-any-phase": [m, 'phase === "unsure" && state.unsureWhy !== "unreadable" ?', 'state.unsureWhy !== "unreadable" ?'],
  "a-unsure-never-anew": [r, 'if (step.state.phase === "unsure" && state.phase !== "unsure") arm', 'if (step.state.phase === "unsure") arm'],
  "a-slot-not-tried": [m, "ending({ ...state, joinTried: [...state.joinTried, state.request!.id] }).state", "ending(state).state"],
};
