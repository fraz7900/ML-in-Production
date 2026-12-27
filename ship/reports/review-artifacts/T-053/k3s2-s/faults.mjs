// My own faults: [file, from, to]. Each text fits exactly once. b_<name>: the builder's fault of that name, planted again by me.
const builders = {};

export default {
  leakDecision: ["menu","      decision = [];","      // retain decision across reports"],
  emptyPairOpensFinal: ["menu","pair = answer.view.samePair;", "pair = answer.view.samePair.length ? answer.view.samePair : view.samePair;"],
  ...Object.fromEntries(Object.entries(builders).map(([name, [file, , from, to]]) => [`b_${name}`, [file, from, to]])),
  // 763: "newest" by the time of closing instead of lock_seq, which codes.ts uses.
  newestByTime: ["read", "AND b.status = 'closed' AND b.lock_seq > a.lock_seq)", "AND b.status = 'closed' AND b.closed_at > a.closed_at)"],
  // 763: a handle of a living account counts as outdated too when any closed one is there: every closed one is refused.
  everyClosedRefused: ["read", "AND b.status = 'closed' AND b.lock_seq > a.lock_seq)", "AND b.status = 'closed' AND b.id <> a.id)"],
  // 783: the advice goes together with everything else that was kept.
  dropsAllKept: ["menu", "notice = { shown: [], kept: notice.kept.filter((line) => line !== WORDS.reader_gone) };", "notice = EMPTY_NOTICE;"],
  // 762: only the case of the sibling is caught, not the one where the report on the screen is closed as well.
  emptyPairOpens: ["menu", "live.view.every((other) => other === id)", "live.view.length > 0 && live.view.every((other) => other === id)"],
  // 762: the report is read again as if it were opened.
  secondLine: ["menu", `notice = shownOnly("No other open report.");
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });`, `notice = shownOnly("No other open report.");
        answer = await readReport(pool, reader, id, { confirmed: true });`],
  // T-055 445: after a failed reading the bio is said to be empty (not the builder's fault, which swallows the warning).
  bioSaidEmpty: ["decisions", 'if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'if (fresh.answer !== "shown") return `Right after that, the bio was empty.${hint}`;'],
  // T-055 445, the builder's own, once more.
  swallowBio: ["decisions", 'if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'if (fresh.answer !== "shown") return "";'],
  // 767: of several kept sentences only the first and the new one stay.
  keepsFirstOnly: ["menu", "[...new Set([...keptNow(state, notice), WORDS[failure]])]", "[...new Set([...keptNow(state, notice).slice(0, 1), WORDS[failure]])]"],
};
