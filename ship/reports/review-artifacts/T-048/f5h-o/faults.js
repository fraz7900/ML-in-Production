// Review only (F5f, O): my faults in the changed product lines, one key at a time.
const app = (from, to) => ({ file: "SignedInApp.tsx", from, to });
const panel = (from, to) => ({ file: "ui/ReportPanel.tsx", from, to });
const box = (from, to) => ({ file: "viewmodel/safetyOutbox.ts", from, to });
module.exports = {
  // F5h, O: my own, in the changed lines
  h_claimNotRestored: box("this.thanksClaimed = previousThanksClaimed;", "void previousThanksClaimed;"),
  h_holdForgets: box("  hold(): void {\n", "  hold(): void {\n    this.waitingThanks = null;\n"),
  h_blockThanked: box('if (unseen && request.kind === "report" && this.claimThanks())', "if (unseen && this.claimThanks())"),
  h_secondNotKept: box('this.claimThanks()) this.queueThanks();', "this.claimThanks() && this.waitingThanks === null) this.queueThanks();"),
  h_closeKeeps: box("    this.thanksSeq = 0;\n    this.waitingThanks = null;\n", "    this.thanksSeq = 0;\n"),
  // F5g, O: my own, in the changed lines
  g_wordlessClaimsUnderCover: panel("            if (covered()) quietLateThanks(request);\n            else if (outbox.claimThanks()) lateThanks(request);\n          }\n        }\n        // A success", "            if (request.report.text !== undefined && covered()) quietLateThanks(request);\n            else if (outbox.claimThanks()) lateThanks(request);\n          }\n        }\n        // A success"),
  g_inheritedUnseen: panel("outbox?.sent(request, thank && !seen", "outbox?.sent(request, !seen"),
  g_inheritedBlockQuiet: panel('thank = request.kind === "block";', "thank = false;"),
  g_inheritedSkipsRest: panel("if (thank) say(request, REPORT_THANKS_TEXT);", "if (!thank) return;\n      say(request, REPORT_THANKS_TEXT);"),
  g_pendingNeverCleared: panel('if (request.kind === "report") pendingReportKey.current = null;', "void 0;"),
  // the two faults kept from the earlier rounds (762, 700), word for word
  snapshotSkip: panel("    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);", "    put(request.kind, NO_LINE);\n    setOpen(false);"),
  m11_onlyUnseen: box('if (request.kind === "report" && request.report.messageId !== undefined) this.reportedMessageIds.add', 'if (!unseen && request.kind === "report" && request.report.messageId !== undefined) this.reportedMessageIds.add'),
  // two guards of one thing, both away
  formBoth: [app("if (outbox.hasOpenForm()) outbox.clearThanksIfSaid();", "void 0;"), app("alreadySaid={visibleThanks.said}", "alreadySaid={false}")],
  // F5f: the key, branch by branch, and the condition that went away
  keySetup: app("          )}\n          {banner}\n", "          )}\n          <>{banner}</>\n"),
  keyWaiting: app("onSignOut={onSignOut} />\n          {banner}\n", "onSignOut={onSignOut} />\n          <>{banner}</>\n"),
  keyChat: app("          {banner}\n        </Underneath>\n        {practiceLayer}", "          <>{banner}</>\n        </Underneath>\n        {practiceLayer}"),
  keyTabs: app("        {banner}\n        {socketStatus", "        <>{banner}</>\n        {socketStatus"),
  condition: app("{visibleThanks === null || outbox === null ? null : (", "{profile.data === null || visibleThanks === null || outbox === null ? null : ("),
  onlySetupSilent: app("{visibleThanks === null || outbox === null ? null : (", '{profile.errorCode === "not_found" || visibleThanks === null || outbox === null ? null : ('),
  // F5e, the screen
  shownForNever: app("            shownFor.current = { outbox, id };\n", ""),
  shownForAnyBox: app("shownFor.current?.outbox === outbox && shownFor.current.id === waitingThanks.id", "shownFor.current?.id === waitingThanks.id"),
  keyWithoutBox: app("key={`${outboxKey}-${visibleThanks.id}`}", "key={visibleThanks.id}"),
  alreadySaidFalse: app("alreadySaid={visibleThanks.said}", "alreadySaid={false}"),
  besideForm: app("waitingThanks === null || hasOpenForm", "waitingThanks === null"),
  formNoClear: app("if (outbox.hasOpenForm()) outbox.clearThanksIfSaid();", "void 0;"),
  tabNoClear: app("prevPlace.current.tab === tab && prevPlace.current.chatWith === chatWith", "prevPlace.current.chatWith === chatWith"),
  chatNoClear: app("prevPlace.current.tab === tab && prevPlace.current.chatWith === chatWith", "prevPlace.current.tab === tab"),
  placeAtMount: app("if (prevPlace.current.tab === tab && prevPlace.current.chatWith === chatWith) return;", ""),
  noClaim: app("&& outbox.claimThanks()) outbox.queueThanks();", ") outbox.queueThanks();"),
  seenToo: app('else if (unseen && request.kind === "report" && outbox.claimThanks())', 'else if (request.kind === "report" && outbox.claimThanks())'),
  notLast: app("{ fallback: true }", "{ fallback: false }"),
  // F5c, the panel and the line
  coverClaims1: panel("          else if (reportFormKey(request) === formKeyRef.current) {\n            if (covered()) quietLateThanks(request);\n            else if (outbox.claimThanks())", "          else if (reportFormKey(request) === formKeyRef.current) {\n            if (outbox.claimThanks())"),
  coverClaims2: panel("latestWords.current.trim() === request.report.text) {\n            if (covered()) quietLateThanks(request);\n            else if (outbox.claimThanks())", "latestWords.current.trim() === request.report.text) {\n            if (outbox.claimThanks())"),
  noClaim1: panel("          else if (reportFormKey(request) === formKeyRef.current) {\n            if (covered()) quietLateThanks(request);\n            else if (outbox.claimThanks())", "          else if (reportFormKey(request) === formKeyRef.current) {\n            if (covered()) quietLateThanks(request);\n            else if (true)"),
  noClaim2: panel("latestWords.current.trim() === request.report.text) {\n            if (covered()) quietLateThanks(request);\n            else if (outbox.claimThanks())", "latestWords.current.trim() === request.report.text) {\n            if (covered()) quietLateThanks(request);\n            else if (true)"),
  quietKeepsLine: panel("    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);", "    closeAfterLateThanks(request);"),
  quietNoClose: panel("    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);", "    put(request.kind, NO_LINE);"),
  shownUnderCover: panel("if (!saidAtMount && !hidden) {", "if (!saidAtMount) {"),
  spokenOnceOnly: panel("useSpoken(!saidAtMount && (shown || !hidden) ? text : null);", "useSpoken(!saidAtMount ? text : null);"),
  spokenOnlyFree: panel("useSpoken(!saidAtMount && (shown || !hidden) ? text : null);", "useSpoken(!saidAtMount && !hidden ? text : null);"),
  notTold: panel("if (id !== undefined) onSaid?.(id);", "void onSaid;"),
  filledFromStart: panel("return <Notice text={!saidAtMount && shown ? text : null} live />;", "return <Notice text={!saidAtMount && !hidden ? text : null} live />;"),
  // F5d and F5e, the box
  queueSilent: box("said: false };\n    this.publish(this.people);", "said: false };"),
  markSilent: box("this.waitingThanks = { id, said: true };\n    this.publish(this.people);", "this.waitingThanks = { id, said: true };"),
  markAnyId: box("this.waitingThanks === null || this.waitingThanks.id !== id || this.waitingThanks.said", "this.waitingThanks === null || this.waitingThanks.said"),
  clearSilent: box("    this.waitingThanks = null;\n    this.publish(this.people);", "    this.waitingThanks = null;"),
  clearUnsaid: box("this.closed || this.waitingThanks === null || !this.waitingThanks.said", "this.closed || this.waitingThanks === null"),
  oldestWins: box("  queueThanks(): void {\n    if (this.closed) return;", "  queueThanks(): void {\n    if (this.closed || this.waitingThanks !== null) return;"),
  sameNumber: box("id: ++this.thanksSeq", "id: 1"),
  closeKeeps: box("    this.thanksSeq = 0;\n    this.waitingThanks = null;\n", ""),
  retryAlways: box('this.sent(request, accepted || request.kind === "block")', "this.sent(request, true)"),
  retryBlockQuiet: box('this.sent(request, accepted || request.kind === "block")', "this.sent(request, accepted)"),
  retryNever: box('this.sent(request, accepted || request.kind === "block")', 'this.sent(request, request.kind === "block")'),
};
