// Faults for P13c: those of the earlier rounds that no test noticed, and two of my own. See faults.cjs for the form.
const a = "practice/answerMachine.ts";
const o = "practice/ownState.ts";
const w = "ui/PracticeWait.tsx";

module.exports = {
  "c-front-only": [a, "Object.keys(state.known).filter((other) => other !== id);", "Object.keys(state.known).filter((other) => other === state.shownId);"],
  "c-old-word-enough": [a, "outdate(all, other, input.now), state)", "outdate(all, other, -Infinity), state)"],
  "c-comes-first": [a, "  return front(to(admit(back, request, now, now)));", "  return front(to({ ...admit(back, request, now, now), shownId: id }));"],
  "c-wait-in-reach-ios": [w, "accessibilityElementsHidden={covered}", ""],
  "c-wait-in-reach-android": [w, 'importantForAccessibility={covered ? "no-hide-descendants" : "auto"}', ""],
  "c-wait-no-background": [w, 'all: { flex: 1, backgroundColor: "#fff" }', "all: { flex: 1 }"],
  "c-no-queue": ["ui/usePracticeSpoken.ts", "{ queue: true }", "{ queue: false }"],
  "c-not-told-at-start": [o, "      wanted = requestsOn;\n      tell();", "      wanted = requestsOn;"],
  "c-not-told-at-end": [o, "        wanted = null;\n        tell();", "        wanted = null;"],
  "c-unreadable-is-failure": [o, ' && kind !== "unreadable"', ""],
  // Of my own: after a change that failed the row says nothing to a listener that asks only for `saving`.
  "c-saving-stays": [o, "        wanted = null;\n        tell();", "        tell();\n        wanted = null;"],
};
