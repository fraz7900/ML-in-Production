// My own faults: [file, from, to]. Each text fits exactly once.
export default {
  // The notice of the last decision is not forgotten once an account was shown.
  neverForgotten: ["menu", '  const notice = state.sticky;\n  state.sticky = "";\n  const person = found.view;', "  const notice = state.sticky;\n  const person = found.view;"],
  // The notice is forgotten before the lookup has answered.
  forgottenEarly: ["menu", '  const found = await findByHandle(pool, reader, handle);\n', '  const early = state.sticky;\n  state.sticky = "";\n  const found = await findByHandle(pool, reader, handle);\n  if (found.answer === "shown") state.sticky = early;\n'],
  // The page is cleared after it was printed: nothing stands above the question.
  clearedAfter: ["menu", '  if (notice) terminal.clear();\n  terminal.print([...notice ? [notice] : [], "", ...lines]);', '  terminal.print([...notice ? [notice] : [], "", ...lines]);\n  if (notice) terminal.clear();'],
  // The page of the closing shows the notice, but not whom it is about.
  noticeForPage: ["menu", '  terminal.print([...notice ? [notice] : [], "", ...lines]);', '  terminal.print(notice ? [notice] : ["", ...lines]);'],
  // "3, no": the notice is gone from the menu after "go back".
  newForgets: ["menu", '  ], "new", state.sticky);', '  ], "new", state.sticky);\n  state.sticky = "";'],
  // The status is kept after a refused code.
  prefixLost: ["menu", "    kept: [...lead ? [lead] : [], kept],", "    kept: [kept],"],
  // After the own line the last line still speaks of the decision before.
  ownLineKeepsState: ["menu", '      if (line.own) session.onDecision?.("idle");\n', ""],
  // The decision is lost beside "Only the report could not be shown." after Enter.
  listForgets: ["menu", "kept: [state.sticky, ...notice.kept] };", "kept: notice.kept };"],
  // The warning after a failed reading is swallowed: report (841, not my own fault), account, bio.
  swallowReport: ["decisions", 'stateNow(pool, reader, { reportId: about.reportId });\n  if (now.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'stateNow(pool, reader, { reportId: about.reportId });\n  if (now.answer !== "shown") return "";'],
  swallowAccount: ["decisions", 'accountStateNow(pool, reader, about.accountId);\n    if (now.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'accountStateNow(pool, reader, about.accountId);\n    if (now.answer !== "shown") return "";'],
  swallowBio: ["decisions", 'if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;', 'if (fresh.answer !== "shown") return "";'],
  // A bio of a closed account is told as other text.
  closedBioAsText: ["decisions", 'if (fresh.view.deletedByPerson || fresh.view.status === "closed") {', "if (false) {"],
};
