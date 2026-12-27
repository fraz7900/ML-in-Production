export const faults = {
  762: ["menu", "762:", `      if (live.answer === "shown" && live.view.every((other) => other === id)) {
        notice = shownOnly("No other open report.");
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
        continue;
      }
`, ""],
  763: ["menu", "763:", `    if (person.hasNewerClosed) {
      return shownOnly("This person has had another account since. No code was made. Look up this person's newest handle instead.");
    }
`, ""],
  767: ["menu", "767:", "[...new Set([...keptNow(state, notice), WORDS[failure]])]", "[...keptNow(state, notice), WORDS[failure]]"],
  783: ["menu", "783:", "notice = await refreshMenuNotice(state, notice);", "notice = afterEnter(state, notice);"],
  forgetWhenBusy: ["menu", "783: keeps the restart advice", '    if (current === "ok") {',
    '    if (current !== "account_gone" && current !== "no_account") {'],
  784: ["menu", "784:", `session.onDecision?.("idle");
  const { terminal } = session;
  if (tooNarrow(terminal.width())) return shownOnly(TOO_NARROW);`, `session.onDecision?.("idle");
  const { terminal } = session;
  if (tooNarrow(terminal.width())) return happenedOnly(TOO_NARROW);`],
  narrowDuringConfirmation: ["menu", "784: drops the warning when", `  ], "new", state.sticky);
  if (confirmed === "narrow") return shownOnly(TOO_NARROW);`, `  ], "new", state.sticky);
  if (confirmed === "narrow") return happenedOnly(TOO_NARROW);`],
  820: ["menu", "820:", '  if (found.answer === "not_found") return shownOnly("No account has that handle.");', `  if (found.answer === "not_found") {
    const notice = [state.sticky, "No account has that handle."].filter(Boolean).join(" ");
    const kept = state.sticky;
    state.sticky = "";
    return shownKept(notice, kept);
  }`],
  821: ["decisions", "821:", "The person was banned at that moment. Nothing was done.", "The person is banned. Nothing was done."],
  neverForgotten: ["menu", "822: consumes", `  const notice = state.sticky;
  state.sticky = "";
  const person = found.view;`, `  const notice = state.sticky;
  const person = found.view;`],
  newForgets: ["menu", "822: keeps", '  ], "new", state.sticky);', '  ], "new", state.sticky);\n  state.sticky = "";'],
  swallowAccount: ["decisions", "823:", `accountStateNow(pool, reader, about.accountId);
    if (now.answer !== "shown") return \`What was true then could not be read. Look again before doing anything.\${hint}\`;`,
  `accountStateNow(pool, reader, about.accountId);
    if (now.answer !== "shown") return "";`],
  swallowBio: ["decisions", "445:", 'if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;',
    'if (fresh.answer !== "shown") return "";'],
  repeatMinute: ["menu", "845:", '], "code", notice);',
    '], "code", notice.replace("Look again in a minute.", "Look again in a minute. Look again in a minute."));'],
  closeNotInDecisions: ["report", "768\\(a\\):", "'lift', 'close_account', 'empty_bio'", "'lift', 'empty_bio'"],
  refusedCodeIsUnsure: ["codes", "768\\(b\\):", "      const code = await createInvitation(", "      wrote = true;\n      const code = await createInvitation("],
};
