import opus from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3s-o/faults.mjs";

const originals = Object.fromEntries(["newestByTime", "emptyPairOpens", "dropsAllKept", "keepsFirstOnly"].map((name) => {
  const [file, before, after] = opus[name];
  return [name, [file, `855 ${name}:`, before, after]];
}));

export const faults = {
  ...originals,
  pinnedMenu: ["menu", "859:", "", ""],
  emptyPairOpens: ["menu", "855 emptyPairOpens:", "pair = answer.view.samePair;",
    "pair = answer.view.samePair.length ? answer.view.samePair : view.samePair;"],
  dropsAdviceBesideReceipt: ["menu", "85[06]:", "? notice.kept.filter((line) => line === WORDS.reader_gone) : notice.kept;",
    "? [] : notice.kept;"],
  neverDropsAdvice: ["menu", "850:.*live", 'if (current === "ok") {', 'if (false && current === "ok") {'],
  firstReadDecides: ["menu", "851:", "pair = answer.view.samePair;",
    'pair = live.answer === "shown" ? live.view : answer.view.samePair;'],
  failedReadUsesOldPair: ["menu", "852:", 'let pair = live.answer === "shown" ? live.view : [];',
    'let pair = live.answer === "shown" ? live.view : view.samePair;'],
  forgetsCurrent: ["menu", "857:", "    seen.add(currentId);\n", ""],
  duplicatesFailure: ["menu", "858:",
    "return { shown: [...new Set([...kept, ...wordPart.shown])], kept: [...new Set([...kept, ...wordPart.kept])] };",
    "return { shown: [...kept, ...wordPart.shown], kept: [...kept, ...wordPart.kept] };"],
  clearsDecisionOnStay: ["menu", "859:", '    if (typed === "m" && others.length > 0) {',
    '    if (typed === "m" && others.length > 0) {\n      decision = [];'],
};
