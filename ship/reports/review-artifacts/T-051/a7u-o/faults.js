const P = "screens/ProfileScreen.tsx", A = "session/authController.ts", O = "viewmodel/safetyOutbox.ts", K = "viewmodel/askedRequests.ts", D = "screens/DiscoveryScreen.tsx", S = "SignedInApp.tsx", R = "ui/ReportPanel.tsx";
const f = (file, from, to) => [{ file, from, to }];
module.exports = {
  // T-048 questions
  q1: f(A, "    this.questions = { out: 0 };\n    this.endDoubt();", "    this.endDoubt();"),
  q2: f(A, "      qs.out -= 1;", "      this.questions.out -= 1;"),
  q3: f(A, "    this.cancelCheck();\n    this.endDoubt();\n    this.sessionEpoch += 1;\n    this.ending = this.currentSession();", "    this.cancelCheck();\n    this.sessionEpoch += 1;\n    this.ending = this.currentSession();"),
  q4: f(A, "    this.endDoubt();\n    this.sessionEpoch += 1;\n    this.farewell = answer.eraseBy;", "    this.sessionEpoch += 1;\n    this.farewell = answer.eraseBy;"),
  q5: f(A, "    this.endDoubt();\n    this.sessionEpoch += 1;\n    this.refused = null;\n    this.update({ state: { kind: \"signedOut\" }, barred: null, error: SESSION_ENDED_TEXT", "    this.sessionEpoch += 1;\n    this.refused = null;\n    this.update({ state: { kind: \"signedOut\" }, barred: null, error: SESSION_ENDED_TEXT"),
  q6: f(A, "    if (this.questions.out > 0) return;", ""),
  // drafts and thanks
  d1: f(O, "if (this.scopedDrafts.get(scopedKey) === held.text) this.scopedDrafts.set(scopedKey, \"\");", ""),
  d2: f(O, "    if (this.draft(accountId) === held.text) this.setDraft(accountId, \"\");\n    else this.publish(this.people);", "    this.setDraft(accountId, \"\");"),
  d3: f(O, "    this.placeDraft.delete(key);\n", ""),
  d4: f(O, "    if (shown === \"\") return;\n", ""),
  d5: f(R, "outbox?.draftShownAt(target.accountId, place, draftScope);", "outbox?.draftShownAt(target.accountId, place);"),
  d6: f(O, "this.scopedDrafts, this.placeDraft, this.openMessageForm", "this.scopedDrafts, this.openMessageForm"),
  t1: f(S, "<Notice text={reportNotice} live />", "<Notice text={reportNotice} />"),
  t2: f(S, "        setFormTick((t) => t + 1);", "        if (outbox.hasOpenForm()) setReportNotice(null);\n        setFormTick((t) => t + 1);"),
  // search
  s1: f(D, "        if (refreshDue.current && !browsing.current && pages.current === 1) {\n          refreshDue.current = false;\n          void reread().catch(() => undefined);\n        }\n        return;", "        return;"),
  s2: f(D, "        if (refreshDue.current && !browsing.current && pages.current === 1) {\n          refreshDue.current = false;\n          void reread().catch(() => undefined);\n        }\n        return;", "        if (refreshDue.current && !browsing.current && pages.current === 1) void reread().catch(() => undefined);\n        return;"),
  s3: f(D, "        if (refreshDue.current && !browsing.current && pages.current === 1) {\n          refreshDue.current = false;\n          void reread().catch(() => undefined);\n        }\n        return;", "        if (!browsing.current && pages.current === 1) void reread().catch(() => undefined);\n        return;"),
  // asked
  a1: f(P, "    startSendingAsked(api, profile.accountId);\n", ""),
  a2: f(P, "        finishSendingAsked(api, profile.accountId, false);\n", ""),
  a3: f(P, "      finishSendingAsked(api, profile.accountId, true);\n      setListBlocked(true);\n      setNotice(\"Friend request sent.\");", "      setListBlocked(true);\n      setNotice(\"Friend request sent.\");"),
  a4: f(P, "        finishSendingAsked(api, profile.accountId, true);\n        setListBlocked(true);\n        setNotice(CONFLICT_NEUTRAL_TEXT);", "        finishSendingAsked(api, profile.accountId, false);\n        setListBlocked(true);\n        setNotice(CONFLICT_NEUTRAL_TEXT);"),
  a5: f(P, "        if (!canForgetAsked(api, profile.accountId, readSeq)) return;\n", ""),
  a6: f(K, "!(inFlight.get(api)?.has(id) ?? false) && ", ""),
  a7: f(K, " && readSeq > (doneAt.get(api)?.get(id) ?? 0)", ""),
  a8: f(S, "close: () => clearAskedRequests(api)", "close: () => undefined"),
  a9: f(P, "          rememberAsked(api, profile.accountId);\n          setListBlocked(true);\n          setAsking(false);\n          setNotice((currentNotice) => (currentNotice === null ||", "          setListBlocked(true);\n          setAsking(false);\n          setNotice((currentNotice) => (currentNotice === null ||"),
  a10: f(P, "const sent = !sending && (askedNow || listBlocked);", "const sent = askedNow || listBlocked;"),
  a11: f(P, "        setListBlocked(false);\n        setNotice((currentNotice) =>\n", "        setNotice((currentNotice) =>\n"),
  a12: f(P, "currentNotice === SENT_REQUEST_TEXT || currentNotice === ASKED_YOU_TEXT || currentNotice === \"Friend request sent.\" ? null", "currentNotice === SENT_REQUEST_TEXT || currentNotice === \"Friend request sent.\" ? null"),
  a13: f(P, "        setListBlocked(false);\n        setNotice(messageFor(failure));", "        setNotice(messageFor(failure));"),
  a14: f(K, "  for (const map of [bySession, inFlight, doneAt, seq]) map.delete(api);\n  notify(api);", "  for (const map of [bySession, inFlight, doneAt, seq]) map.delete(api);"),
};
Object.assign(module.exports, {
 "R2": [
  {
   "file": "session/authController.ts",
   "from": "    if (this.questions.out > 0) return;\n    void this.askAccount(true);\n",
   "to": "    void this.askAccount(true);\n"
  }
 ],
 "R10": [
  {
   "file": "session/authController.ts",
   "from": "DOUBT_RETRY_MS = [5_000, 15_000]",
   "to": "DOUBT_RETRY_MS = [5_000, 15_000, 45_000]"
  }
 ],
 "R11": [
  {
   "file": "session/authController.ts",
   "from": "        } else {\n          this.endDoubt();\n        }\n",
   "to": "        }\n"
  }
 ],
 "W11": [
  {
   "file": "ui/ReportPanel.tsx",
   "from": "      outbox.setFormOpen(token, false);\n",
   "to": ""
  }
 ],
 "A10": [
  {
   "file": "SignedInApp.tsx",
   "from": "        else if (unseen && request.kind === \"report\")",
   "to": "        else if (request.kind === \"report\")"
  }
 ],
 "L1": [
  {
   "file": "hooks/loaderStore.ts",
   "from": "        if (request > this.answered && options?.silent !== true) {\n          this.pendingError = {",
   "to": "        if (options?.silent !== true) {\n          this.pendingError = {"
  }
 ],
 "L5": [
  {
   "file": "screens/ChatScreen.tsx",
   "from": "(gone ? undefined : reload({ silent: true }))",
   "to": "(gone ? undefined : reload())"
  }
 ],
 "S6": [
  {
   "file": "screens/DiscoveryScreen.tsx",
   "from": "      setError(null);\n      if (refreshDue.current && !browsing.current && pages",
   "to": "      setError(null);\n      if (refreshDue.current && pages"
  }
 ],
 "P3": [
  {
   "file": "screens/ProfileScreen.tsx",
   "from": "    if (outgoing) {\n      rememberAsked(api, profile.accountId);\n",
   "to": "    if (outgoing) {\n"
  }
 ],
 "P4": [
  {
   "file": "screens/ProfileScreen.tsx",
   "from": "        if (mineOutgoing?.status === \"pending\") {\n          rememberAsked(api, profile.accountId);\n",
   "to": "        if (mineOutgoing?.status === \"pending\") {\n"
  }
 ],
 "P8": [
  {
   "file": "screens/ProfileScreen.tsx",
   "from": "        if (forConflict && mounted.current && outgoingReads.current.isCurrent(mine)) setNotice(CONFLICT_NEUTRAL_TEXT);",
   "to": ""
  }
 ],
 "C3": [
  {
   "file": "viewmodel/practiceCard.ts",
   "from": "if (active === null || (active.place !== -1 && active.place !== place)) active",
   "to": "if (active === null) active"
  }
 ]
});
