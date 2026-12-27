// Review only (F8b/F9, O): my planted faults in the changed product lines, one key at a time. In memory only.
const box = (from, to) => ({ file: "viewmodel/safetyOutbox.ts", from, to });
const panel = (from, to) => ({ file: "ui/ReportPanel.tsx", from, to });
const asked = (from, to) => ({ file: "viewmodel/askedRequests.ts", from, to });
const profile = (from, to) => ({ file: "screens/ProfileScreen.tsx", from, to });
module.exports = {
  // Part 1, mine
  // the empty entry is put wherever the fallback's words differ too: an unsent draft of the person hidden from the form
  p1_clearWhateverIsInherited: box("(current ?? fallback)?.words.trim() === request.report.text", "current === undefined || current.words.trim() === request.report.text"),
  // the guard of 579 protects the empty entry too (moved above the clearing)
  p1_guardAlsoScoped: box("    if (clearScoped) this.scopedDrafts.set(scopeKey, { words: \"\" });\n    const shownMsg = this.openMessageForm.get(person);\n    if (shownMsg !== undefined && request.report.messageId !== undefined && shownMsg !== request.report.messageId) return;\n",
    "    const shownMsg = this.openMessageForm.get(person);\n    if (shownMsg !== undefined && request.report.messageId !== undefined && shownMsg !== request.report.messageId) return;\n    if (clearScoped) this.scopedDrafts.set(scopeKey, { words: \"\" });\n"),
  // the fallback is not dropped when it is the retyped entry that was just cleared
  p1_fallbackOfRetypedStays: box("(fallback === draft || (sent && clearScoped && fallback === current))", "(fallback === draft)"),
  // no trim: a draft with a space is not the words that were sent
  p1_noTrim: box("(current ?? fallback)?.words.trim() === request.report.text", "(current ?? fallback)?.words === request.report.text"),
  // 838, the three of round 1
  o_inheritedNotNoted: box("this.scopedDrafts.get(draftKeyOf(request.report)) ?? this.drafts.get(personOf(request));", "this.scopedDrafts.get(draftKeyOf(request.report));"),
  o_callAlwaysUnseen: panel('thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)', 'thank && ((request.kind === "report" && blockFailureSeen !== undefined) || (!seen && blockFailureSeen === undefined))'),
  o_snapshotNoWords: panel('const afterWords = cleared ? "" : (request.report.text ?? "");', 'const afterWords = "";'),
  // not a fault: my advice for the retry that ends after the sign-out
  adviceClosedRetry: box("    this.settled(since);\n    // `block.applied`", "    this.settled(since);\n    if (this.closed) return;\n    // `block.applied`"),
  // Part 2, mine
  // an accepted list notes the friendship's number but not the request's
  p2_acceptedAskedUnnumbered: profile("          rememberFriend(askedKey, profile.accountId, readSeq);\n          rememberAsked(askedKey, profile.accountId, readSeq);", "          rememberFriend(askedKey, profile.accountId, readSeq);\n          rememberAsked(askedKey, profile.accountId);"),
  // the pending request found after a refused send is not numbered
  p2_conflictPendingUnnumbered: profile("      rememberAsked(askedKey, profile.accountId, readSeq);\n      setNotice(SENT_REQUEST_TEXT);\n      return;", "      rememberAsked(askedKey, profile.accountId);\n      setNotice(SENT_REQUEST_TEXT);\n      return;"),
  // a friendship is said with the refused send's own line: it stays then
  p2_friendshipAsString: profile("currentNotice === CONFLICT_NEUTRAL_TEXT ? currentNotice : FRIENDSHIP_NOTICE", "CONFLICT_NEUTRAL_TEXT"),
  // the refused send's line is turned into the friendship's one
  p2_refusedBecomesFriendship: profile("currentNotice === CONFLICT_NEUTRAL_TEXT ? currentNotice : FRIENDSHIP_NOTICE", "FRIENDSHIP_NOTICE"),
  // equal numbers may forget
  p2_equalForgets: asked("readSeq > (doneAt.get(api)?.get(id) ?? 0)", "readSeq >= (doneAt.get(api)?.get(id) ?? 0)"),
  // the finished send is not numbered at its answer
  p2_sendUnnumbered: asked("rememberAsked(api, id, bump(api))", "rememberAsked(api, id)"),
};
