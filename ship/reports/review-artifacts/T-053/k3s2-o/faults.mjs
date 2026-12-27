// Planted by vitest.config.mjs in memory: [file, from, to]. Each text fits exactly once at fd349349.
export default {
  // My own, in the changed lines.
  // 859, 556: going on to another report does not forget the decision made on the one before.
  carriesDecision: ["menu", "      decision = [];\n      id = nextId;", "      id = nextId;"],
  // 859: only the first decision of a report is held, a second one on the same page is not.
  firstDecisionOnly: ["menu", "    decision = decided.kept;", "    if (!decision.length) decision = decided.kept;"],
  // 859: the refused sibling takes the decision off the page.
  refusalDropsDecision: ["menu", "const kept = [...decision, nextOpened.declined];", "const kept = [nextOpened.declined];"],
  // 851, 852: the second read writes an open_report line for the report already on the screen.
  secondReadLogs: ["menu", `      if (pair.every((other) => other === id)) {
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });`, `      if (pair.every((other) => other === id)) {
        answer = await readReport(pool, reader, id, { confirmed: true });`],
  // 857: not only the report on the screen stays seen but everything does.
  nothingForgotten: ["menu", "    seen.clear();\n    seen.add(currentId);", "    seen.add(currentId);"],
  // The four of round 1 (855).
  newestByTime: ["read", "AND b.status = 'closed' AND b.lock_seq > a.lock_seq)", "AND b.status = 'closed' AND b.closed_at > a.closed_at)"],
  dropsAllKept: ["menu", "notice = { shown: [], kept: notice.kept.filter((line) => line !== WORDS.reader_gone) };", "notice = EMPTY_NOTICE;"],
  keepsFirstOnly: ["menu", "[...new Set([...keptNow(state, notice), WORDS[failure]])]", "[...new Set([...keptNow(state, notice).slice(0, 1), WORDS[failure]])]"],
  // emptyPairOpens in the new shape: when nothing at all is open any more, the old list of the page decides.
  emptyPairOpens: ["menu", "pair = answer.view.samePair;", "pair = answer.view.samePair.length ? answer.view.samePair : view.samePair;"],
  // T-055 445.
  swallowBio: ["decisions", 'if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'if (fresh.answer !== "shown") return "";'],
};
