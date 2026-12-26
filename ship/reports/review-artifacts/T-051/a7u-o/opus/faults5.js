// Review only: faults in the product lines of de22ac49..d39141f3, one at a time. "fix*" are possible repairs, not faults.
const APP = "SignedInApp.tsx";
const LOAD = "hooks/loaderStore.ts";
const DISC = "screens/DiscoveryScreen.tsx";
const PROF = "screens/ProfileScreen.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const REQ = "screens/RequestsScreen.tsx";
const CHAT = "screens/ChatScreen.tsx";
const AUTH = "session/authController.ts";
const PANEL = "ui/ReportPanel.tsx";
const OUT = "viewmodel/safetyOutbox.ts";
const CARD = "viewmodel/practiceCard.ts";
const ENDS = "api/endpoints.ts";
module.exports = {
  none5: { file: APP, from: "  const editSavingRef = useRef(false);\n", to: "  const editSavingRef = useRef(false); // control\n" },
  // AuthController (565, 662)
  R1: { file: AUTH, from: "    this.countsFrom = this.asked + 1;\n    this.liftMark += 1;\n    void this.maybeRenew(false);", to: "    this.countsFrom = this.asked + 1;\n    void this.maybeRenew(false);" },
  R2: { file: AUTH, from: "    if (this.questionsOut > 0) return;\n    void this.askAccount(true);\n", to: "    void this.askAccount(true);\n" },
  R3: { file: AUTH, from: "      this.doubtAttempt = 0;\n      this.requestDoubtCheck();\n      return;", to: "      this.requestDoubtCheck();\n      return;" },
  R4: { file: AUTH, from: "      this.requestDoubtCheck();\n      return;\n    }\n    this.endDoubt();", to: "      return;\n    }\n    this.endDoubt();" },
  R5: { file: AUTH, from: "    this.endDoubt();\n    this.countsFrom = this.asked + 1; // what", to: "    this.countsFrom = this.asked + 1; // what" },
  R6: { file: AUTH, from: "      if (this.doubtSince !== null && this.questionsOut === 0 && this.token() === token && this.view.barred === null && !this.keyDead()) {\n        void this.askAccount(true);\n      }\n      return answer !== TIMEOUT;", to: "      return answer !== TIMEOUT;" },
  R7: { file: AUTH, from: "      if (clearsDoubt) this.endDoubt();\n", to: "      this.endDoubt();\n" },
  R8: { file: AUTH, from: "      if (clearsDoubt) this.endDoubt();\n", to: "" },
  R9: { file: AUTH, from: "DOUBT_RETRY_MS = [5_000, 15_000]", to: "DOUBT_RETRY_MS = [5_000]" },
  R10: { file: AUTH, from: "DOUBT_RETRY_MS = [5_000, 15_000]", to: "DOUBT_RETRY_MS = [5_000, 15_000, 45_000]" },
  R11: { file: AUTH, from: "        } else {\n          this.endDoubt();\n        }\n", to: "        }\n" },
  R12: { file: AUTH, from: "    if (this.doubtSince !== null && this.doubtTimer === null && this.questionsOut === 0 && this.token() === token && this.view.barred === null && !this.keyDead()) {\n      void this.askAccount(true);\n    }\n    return answer !== TIMEOUT;", to: "    return answer !== TIMEOUT;" },
  R13: { file: AUTH, from: "(fromDoubt || clearsDoubt)", to: "fromDoubt" },
  R14: { file: AUTH, from: "            if (this.view.barred === null && !this.keyDead()) this.requestDoubtCheck();", to: "            this.requestDoubtCheck();" },
  R15: { file: AUTH, from: "asked > this.doubtSince;", to: "asked >= this.doubtSince;" },
  R16: { file: AUTH, from: "      this.liftMark += 1;\n      this.accountAlive(era);", to: "      this.accountAlive(era);" },
  // Words of a report (579) and the late thanks (661, 681, 628)
  W1: { file: OUT, from: "    return this.scopedDrafts.has(key) ? this.scopedDrafts.get(key)! : (this.drafts.get(accountId) ?? \"\");", to: "    return this.scopedDrafts.get(key) || (this.drafts.get(accountId) ?? \"\");" },
  W2: { file: OUT, from: "    if (this.closed) return;\n    const key = `${accountId}\\0${scopeKey}`;", to: "    const key = `${accountId}\\0${scopeKey}`;" },
  W3: { file: OUT, from: "    this.scopedDrafts.set(key, words);\n    if (words === \"\") this.forgetDraft(accountId);\n    else this", to: "    this.scopedDrafts.set(key, words);\n    if (words !== \"\") this" },
  W4: { file: OUT, from: "      if (key.startsWith(prefix)) this.scopedDrafts.delete(key);\n", to: "" },
  W5: { file: OUT, from: "    if (this.scopedDrafts.get(scopeKey)?.trim() === request.report.text) this.scopedDrafts.set(scopeKey, \"\");\n", to: "" },
  W6: { file: OUT, from: "    if (this.scopedDrafts.get(scopeKey)?.trim() === request.report.text) this", to: "    this" },
  W7: { file: OUT, from: "[this.drafts, this.scopedDrafts, this.places", to: "[this.drafts, this.places" },
  W8: { file: OUT, from: "this.openMessageForm, this.openForms, this.written", to: "this.openMessageForm, this.written" },
  W9: { file: PANEL, from: "  const draftScope = `${target.context}\\0${target.messageId ?? \"\"}`;", to: "  const draftScope = `${target.context}\\0`;" },
  W10: { file: PANEL, from: "    outbox.setFormOpen(token, true);\n", to: "" },
  W11: { file: PANEL, from: "      outbox.setFormOpen(token, false);\n", to: "" },
  W12: { file: PANEL, from: "outbox?.draftFor(personOf(request), formScope) === \"\"", to: "outbox?.draftFor(personOf(request), draftScope) === \"\"" },
  W13: { file: PANEL, from: "if (!confirmGuard() || blockSending.current) return;", to: "if (!confirmGuard()) return;" },
  W14: { file: PANEL, from: "            blockSending.current = false;\n", to: "" },
  W15: { file: PANEL, from: "<Notice text={shown ? BLOCK_CONFIRM_TEXT : null} live />", to: "<Notice text={shown ? BLOCK_CONFIRM_TEXT : null} />" },
  W16: { file: PANEL, from: "<Notice text={shown ? BLOCK_CONFIRM_TEXT : null} live />", to: "<Notice text={BLOCK_CONFIRM_TEXT} live />" },
  W17: { file: PANEL, from: "outbox.draftFor(target.accountId, draftScope)).trim()", to: "outbox.draft(target.accountId)).trim()" },
  // The whole app at the joint
  A1: { file: APP, from: "  useEffect(() => () => clearAskedRequests(api), [api]);\n", to: "" },
  A2: { file: APP, from: "        if (askedAt > friendsAnsweredAt.current) friendsAnsweredAt.current = askedAt;", to: "        friendsAnsweredAt.current = askedAt;" },
  A3: { file: APP, from: "    friendsAnsweredAt.current > chatOpenedAt.current &&\n", to: "" },
  A4: { file: APP, from: "fromAnswer ? friendsAsked.current : 0", to: "friendsAsked.current" },
  A5: { file: APP, from: "fromAnswer ? friendsAsked.current : 0", to: "fromAnswer ? friendsAnsweredAt.current : 0" },
  A6: { file: APP, from: "    reloadFriends({ silent: true });", to: "    reloadFriends();" },
  A7: { file: APP, from: "    setReportNotice(null);\n  }, [tab, chatWith]);", to: "    void 0;\n  }, [tab, chatWith]);" },
  A8: { file: APP, from: "        if (outbox.hasOpenForm()) setReportNotice(null);\n", to: "" },
  A9: { file: APP, from: "{reportNotice === null || outbox?.hasOpenForm() === true ? null :", to: "{reportNotice === null ? null :" },
  A10: { file: APP, from: "        else if (unseen && request.kind === \"report\")", to: "        else if (request.kind === \"report\")" },
  A11: { file: APP, from: "      pendingLanding.current = null;\n      openChat(request.friendship, true);", to: "      openChat(request.friendship, true);" },
  A12: { file: APP, from: "    if (friends.data === null) {\n      if (!friends.loading) pendingLanding.current = null;\n", to: "    if (friends.data === null) {\n" },
  A13: { file: APP, from: "(editSaving || editSavingRef.current)", to: "editSaving" },
  A14: { file: APP, from: "    listed.length < MAX_LIST_ITEMS &&\n", to: "" },
  A15: { file: APP, from: "    if (request.friendship !== undefined) {", to: "    if (request.friendship !== undefined && 1 > 2) {" },
  A16: { file: APP, from: "[friends.data, friends.loading, friends.error]", to: "[friends.data, friends.loading]" },
  Q1: { file: REQ, from: "      recordChange(request);", to: "      recordChange(updated);" },
  // Loader
  L1: { file: LOAD, from: "        if (request > this.answered && options?.silent !== true) {\n          this.pendingError = {", to: "        if (options?.silent !== true) {\n          this.pendingError = {" },
  L2: { file: LOAD, from: " && this.pendingError === null) {", to: ") {" },
  L3: { file: LOAD, from: "          if (code === \"not_found\") this.update({ errorCode: \"not_found\", loading: false });\n          else this", to: "          this" },
  L4: { file: LOAD, from: "code === \"not_found\" ? { error: messageFor(failure), errorCode: code } : (this", to: "(this" },
  L5: { file: CHAT, from: "(gone ? undefined : reload({ silent: true }))", to: "(gone ? undefined : reload())" },
  L6: { file: SETUP, from: "() => (saving.current ? undefined", to: "() => (busy ? undefined" },
  // Search
  S1: [
    { file: DISC, from: "      if (cursor !== undefined && listCursor.current !== cursor) return;\n", to: "" },
    { file: DISC, from: "        if (cursor !== undefined && current.nextCursor !== cursor) return current;\n", to: "" },
  ],
  S2: { file: DISC, from: "      if (cursor !== undefined && listCursor.current !== cursor) return;\n", to: "" },
  S3: { file: DISC, from: "        if (cursor !== undefined && current.nextCursor !== cursor) return current;\n", to: "" },
  S4: { file: DISC, from: "      if (isNewest) browsing.current = false;\n      if (!latest", to: "      browsing.current = false;\n      if (!latest" },
  S5: { file: DISC, from: "      if (pages.current !== 1) return;\n", to: "" },
  S6: { file: DISC, from: "      setError(null);\n      if (refreshDue.current && !browsing.current && pages", to: "      setError(null);\n      if (refreshDue.current && pages" },
  S7: { file: DISC, from: "      if (pages.current !== 1) return;\n", to: "      if (pages.current !== 1) return;\n      void 0;\n", second: true },
  // A person's page
  P1: { file: PROF, from: "useState(() => wasAsked(api, profile.accountId))", to: "useState(false)" },
  P2: { file: PROF, from: "    if (incoming) {\n      setNotice(ASKED_YOU_TEXT);\n      return;\n    }\n", to: "" },
  P3: { file: PROF, from: "    if (outgoing) {\n      rememberAsked(api, profile.accountId);\n", to: "    if (outgoing) {\n" },
  P4: { file: PROF, from: "        if (mineOutgoing?.status === \"pending\") {\n          rememberAsked(api, profile.accountId);\n", to: "        if (mineOutgoing?.status === \"pending\") {\n" },
  P5: { file: PROF, from: "        if (mineOutgoing?.status === \"accepted\") {\n          forgetAsked(api, profile.accountId);\n          setSent(true);", to: "        if (mineOutgoing?.status === \"accepted\") {\n          forgetAsked(api, profile.accountId);\n          setSent(false);" },
  P6: { file: PROF, from: "        forgetAsked(api, profile.accountId);\n        setSent(false);", to: "        setSent(false);" },
  P7: { file: PROF, from: "        checkOutgoing(true);\n", to: "" },
  P8: { file: PROF, from: "        if (forConflict && mounted.current && outgoingReads.current.isCurrent(mine)) setNotice(CONFLICT_NEUTRAL_TEXT);", to: "" },
  P9: { file: PROF, from: "(currentNotice === \"Friend request sent.\" ? currentNotice : SENT_REQUEST_TEXT)", to: "(currentNotice ?? SENT_REQUEST_TEXT)" },
  P10: { file: PROF, from: "        setNotice(CONFLICT_NEUTRAL_TEXT);\n", to: "" },
  // The practice card, the contract
  C1: { file: CARD, from: "(active !== null && 0) || active === null || (active.place !== -1 && active.place !== place)", to: "active === null || active.place !== place", skip: true },
  C2: { file: CARD, from: "if (active === null || (active.place !== -1 && active.place !== place)) active", to: "if (active === null || active.place !== place) active" },
  C3: { file: CARD, from: "if (active === null || (active.place !== -1 && active.place !== place)) active", to: "if (active === null) active" },
  E1: { file: ENDS, from: "  .refine((answer) => answer.friendship === undefined || answer.status === \"accepted\", \"only an accepted request comes with a friendship\")\n", to: "" },
  E2: { file: ENDS, from: "  .refine((answer) => answer.friendship === undefined || answer.friendship.friend === answer.from, \"the new friend is the sender of the request\")", to: "" },
};
delete module.exports.S7;
delete module.exports.C1;
