// Own faults for P13b: see faults.cjs for the form.
const a = "practice/answerMachine.ts";
const o = "practice/ownState.ts";
const c = "viewmodel/practiceCard.ts";
const p = "ui/PracticePart.tsx";
const h = "ui/useShownSentence.ts";

module.exports = {
  "b-ended-not-kept": [a, "dismiss({ ...state, ended: [...state.ended, id] }, id)", "dismiss(state, id)"],
  "b-ended-not-asked": [a, " || state.ended.includes(id)", ""],
  "b-incall-kept": [a, ", inCall: state.yes.inCall === id ? null : state.yes.inCall }", " }"],
  "b-front-no-refresh": ["practice/meeting.ts", "      own.refresh(); // my switch", "      // my switch"],
  "b-settings-no-refresh": ["screens/NotYet.tsx", "  useEffect(() => practiceOwn?.refresh(), [practiceOwn]);\n", ""],
  "b-refresh-side-by-side": [o, "    if (out > 0) again = true;\n    else read();", "    read();"],
  "b-refresh-forgotten": [o, "    if (out > 0) again = true;\n    else read();", "    if (out === 0) read();"],
  "b-again-stays": [o, "      again = false;\n      read();", "      read();"],
  "b-5xx-no-read": [o, ' && kind !== "server") return error', ") return error"],
  "b-failed-stays": [p, "failed !== null && !saving && on === failed.wanted", "failed === undefined"],
  "b-failed-while-saving": [p, "failed !== null && !saving && on", "failed !== null && on"],
  "b-failed-comes-back": [p, "  if (saved) setFailed(null);\n", ""],
  "b-report-not-held": [c, "(ready || !moved)", "true"],
  "b-report-always-held": [c, "(ready || !moved)", "ready"],
  "b-moved-by-new-card": [c, 'guard(above(drawn), same && drawn.kind === "card")', 'guard(above(drawn), drawn.kind === "card")'],
  "b-said-not-shared": [c, "  saidAt.set(door, said);\n", ""],
  "b-said-kept": [c, "said.delete(`${part}:${requestId}`);", "void part;"],
  "b-refused-kept": [c, "      if (refused === requestId) refused = null;\n", ""],
  "b-scroll-other-card": [h, "words.requestId !== requestId || ", ""],
  "b-scroll-past-start": [h, "Math.min(words.y, past)", "past"],
  "b-scroll-always": [h, "if (past > 0) scroll", "scroll"],
  "b-scroll-no-part": [h, " || part.current === 0", ""],
  "b-scroll-part-late": [h, "      part.current = event.nativeEvent.layout.height;\n      show();", "      part.current = event.nativeEvent.layout.height;"],
};
