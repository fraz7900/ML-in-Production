// Review only (F5b, O): my own faults in the new product lines; `file` is relative to apps/mobile/src/.
const box = "viewmodel/safetyOutbox.ts", panel = "ui/ReportPanel.tsx", app = "SignedInApp.tsx", prof = "screens/ProfileScreen.tsx", asked = "viewmodel/askedRequests.ts";
const F = (file, from, to) => ({ file, from, to });
module.exports = {
  // the older faults the repair brief names; those whose text is gone stand below as b1_, f11_, m1_, m8_
  ...Object.fromEntries(["d1", "d3", "d4", "d7", "n1", "n3", "a7"].map((key) => [`old_${key}`, require("./o/faults.js")[key]])),
  ...Object.fromEntries(["equal", "split"].map((key) => [`old_${key}`, require("./s/faults.js")[key]])),
  old_a11: F(prof, "if (!confirmedAsked(askedKey, profile.accountId) && !listBlockedRef.current) setNotice", "setNotice"),
  // not a fault: a possible repair of 750, tried in memory only
  fix750: [
    F(panel, "    say(request, REPORT_THANKS_TEXT);\n    const formScope", "    say(request, REPORT_THANKS_TEXT);\n    if (covered()) thanksWaits.current = true;\n    const formScope"),
    F(panel, "  const nameRef = useRef(name);\n", "  const thanksWaits = useRef(false);\n  useEffect(() => {\n    if (isCovered || !thanksWaits.current) return;\n    thanksWaits.current = false;\n    if (Platform.OS === \"ios\") AccessibilityInfo.announceForAccessibilityWithOptions(REPORT_THANKS_TEXT, { queue: true });\n  }, [isCovered]);\n  const nameRef = useRef(name);\n"),
  ],
  // one thanks for each receipt
  c1_noOrder: F(box, "    for (const [listener, fallback] of entries) if (!fallback) listener(request, unseen);\n    for (const [listener, fallback] of entries) if (fallback) listener(request, unseen);", "    for (const [listener] of [...entries].reverse()) listener(request, unseen);"),
  c2_fallbackFirst: F(box, "if (!fallback) listener(request, unseen);\n    for (const [listener, fallback] of entries) if (fallback)", "if (fallback) listener(request, unseen);\n    for (const [listener, fallback] of entries) if (!fallback)"),
  c3_neverReset: F(box, "    this.thanksClaimed = false;\n    const", "    const"),
  c4_claimAlways: F(box, "    if (this.thanksClaimed) return false;\n", ""),
  c5_noClaimFailed: F(panel, "=== formKeyRef.current && outbox.claimThanks()) lateThanks(request);\n        } else", "=== formKeyRef.current) lateThanks(request);\n        } else"),
  c6_noClaimSame: F(panel, "=== request.report.text && outbox.claimThanks()) lateThanks", "=== request.report.text) lateThanks"),
  c7_appNoClaim: F(app, " && outbox.claimThanks()) {", ") {"),
  c8_claimOtherForm: F(panel, "else if (reportFormKey(request) === formKeyRef.current && outbox.claimThanks())", "else if (outbox.claimThanks() && reportFormKey(request) === formKeyRef.current)"),
  c9_claimEditedForm: F(panel, "if (request.report.text !== undefined && latestWords.current.trim() === request.report.text && outbox.claimThanks())", "if (outbox.claimThanks() && request.report.text !== undefined && latestWords.current.trim() === request.report.text)"),
  // the app's thanks line
  t1_speaksCovered: F(panel, "useSpoken(shown || !hidden ? text : null);", "useSpoken(text);"),
  t2_filledCovered: F(panel, "    if (!hidden) setShown(true);", "    setShown(true);"),
  t3_filledFromStart: F(panel, "  const [shown, setShown] = useState(false);\n  useEffect(() => {\n    if (!hidden)", "  const [shown, setShown] = useState(true);\n  useEffect(() => {\n    if (!hidden)"),
  t4_noKey: F(app, "<LateReportThanks key={visibleThanks.id} text", "<LateReportThanks text"),
  t5_sameId: F(app, "id: ++nextReportNotice.current,", "id: nextReportNotice.current,"),
  t6_tabDropsWaiting: F(app, "    if (thanksShown.current) {\n      thanksShown.current = false;\n      setReportNotice(null);\n    }\n  }, [tab", "    {\n      thanksShown.current = false;\n      setReportNotice(null);\n    }\n  }, [tab"),
  t7_tabKeepsShown: F(app, "      setReportNotice(null);\n    }\n  }, [tab, chatWith]);", "    }\n  }, [tab, chatWith]);"),
  t8_formKeepsShown: F(app, "          setReportNotice(null);\n        }\n        setFormTick", "        }\n        setFormTick"),
  t9_formDropsWaiting: F(app, "if (thanksShown.current && outbox.hasOpenForm())", "if (outbox.hasOpenForm())"),
  // Block's lines
  b1_filledFromStart: F(panel, "  const [shown, setShown] = useState(false);\n  useEffect(() => setShown(true), []);", "  const [shown, setShown] = useState(true);\n  useEffect(() => setShown(true), []);"),
  b2_notLive: F(panel, "text={shown ? text : null} live />;\n}\n\nexport function BlockBack", "text={shown ? text : null} />;\n}\n\nexport function BlockBack"),
  // "do that first" by message
  m1_noFlying: F(box, " || [...this.reportingMessageIds.values()].includes(messageId)", ""),
  m2_noAccepted: F(box, "this.reportedMessageIds.has(messageId) || ", ""),
  m3_anyFlying: F(box, "[...this.reportingMessageIds.values()].includes(messageId)", "this.reportingMessageIds.size > 0"),
  m4_settledKeeps: F(box, "    if (this.reportingMessageIds.delete(since)) this.publish(this.people);\n", ""),
  m5_settledSilent: F(box, "    if (this.reportingMessageIds.delete(since)) this.publish(this.people);", "    this.reportingMessageIds.delete(since);"),
  m6_attemptSilent: F(box, "request.report.messageId);\n      this.publish(this.people);\n    }\n    return since;", "request.report.messageId);\n    }\n    return since;"),
  m7_closeKeeps: F(box, "this.openForms, this.reportingMessageIds, this.reportedMessageIds,", "this.openForms,"),
  m8_generalNever: F(panel, "target.messageId === undefined || (outbox === null", "(outbox === null"),
  m9_noOutbox: F(panel, "(outbox === null ? !alreadySent : !messageReported)", "!messageReported"),
  m10_alreadySent: F(panel, "(outbox === null ? !alreadySent : !messageReported)", "(!messageReported && !alreadySent)"),
  m11_onlyUnseen: F(box, "if (request.kind === \"report\" && request.report.messageId !== undefined) this.reportedMessageIds.add", "if (!unseen && request.kind === \"report\" && request.report.messageId !== undefined) this.reportedMessageIds.add"),
  m12_acceptAtStart: F(box, "      this.reportingMessageIds.set(since, request.report.messageId);", "      this.reportingMessageIds.set(since, request.report.messageId); this.reportedMessageIds.add(request.report.messageId);"),
  // friend memory
  f1_neverRemember: F(prof, "          rememberFriend(askedKey, profile.accountId);\n", ""),
  f2_neverForget: F(prof, "if (canForgetFriend(askedKey, profile.accountId, readSeq)) forgetFriend", "if (false) forgetFriend"),
  f3_alwaysForget: F(prof, "if (canForgetFriend(askedKey, profile.accountId, readSeq)) forgetFriend", "forgetFriend"),
  f4_noDoneAt: F(asked, "  map.set(id, bump(api));\n  friendDoneAt.set(api, map);\n", ""),
  f5_equalSeq: F(asked, "  readSeq > (friendDoneAt", "  readSeq >= (friendDoneAt"),
  f6_clearKeeps: F(asked, "doneAt, friends, friendDoneAt, seq]", "doneAt, friendDoneAt, seq]"),
  f7_clearKeepsDone: F(asked, "doneAt, friends, friendDoneAt, seq]", "doneAt, friends, seq]"),
  f8_forgetSilent: F(asked, "if (friends.get(api)?.delete(id)) notify(api);", "friends.get(api)?.delete(id);"),
  f9_rememberSilent: F(asked, "  friendDoneAt.set(api, map);\n  notify(api);", "  friendDoneAt.set(api, map);"),
  f10_suspensionForgets: F(asked, "cancelSendingAsked = (api: object): void => { inFlight.delete(api);", "cancelSendingAsked = (api: object): void => { inFlight.delete(api); friends.delete(api);"),
  f11_reportOnlyWarns: F(prof, "losesChat={knownFriend && !reportOnly}", "losesChat={knownFriend}"),
  f12_anyFriend: F(asked, "friends.get(api)?.has(id) ?? false;\nexport const rememberFriend", "(friends.get(api)?.size ?? 0) > 0;\nexport const rememberFriend"),
  f13_doneAtAny: F(asked, "readSeq > (friendDoneAt.get(api)?.get(id) ?? 0)", "readSeq > Math.max(0, ...(friendDoneAt.get(api)?.values() ?? []))"),
  // the profile's line
  p1_failedOverwrites: F(prof, " && !listBlockedRef.current) setNotice", ") setNotice"),
  p2_failedNoConfirmed: F(prof, "if (!confirmedAsked(askedKey, profile.accountId) && !listBlockedRef", "if (!listBlockedRef"),
  p3_askedYouStays: F(prof, " || currentNotice === ASKED_YOU_TEXT || currentNotice === \"Friend request sent.\"\n              ? CONFLICT", " || currentNotice === \"Friend request sent.\"\n              ? CONFLICT"),
  p4_acceptedSentStays: F(prof, "currentNotice === null || currentNotice === SENT_REQUEST_TEXT || currentNotice === ASKED_YOU_TEXT || currentNotice", "currentNotice === null || currentNotice === ASKED_YOU_TEXT || currentNotice"),
  p5_acceptedAlways: F(prof, "              : currentNotice,\n          );\n          return;\n        }\n        if (canForgetFriend", "              : CONFLICT_NEUTRAL_TEXT,\n          );\n          return;\n        }\n        if (canForgetFriend"),
  p6_friendNotSent: F(prof, "(askedNow || knownFriend || listBlocked)", "(askedNow || listBlocked)"),
  p7_noNeutral: F(prof, "notice ?? (knownFriend ? CONFLICT_NEUTRAL_TEXT : SENT_REQUEST_TEXT)", "notice ?? SENT_REQUEST_TEXT"),
  p8_refNotSet: F(prof, "    listBlockedRef.current = next;\n", ""),
  p9_emptyKeepsAskedYou: F(prof, "currentNotice === SENT_REQUEST_TEXT || currentNotice === ASKED_YOU_TEXT || currentNotice === \"Friend request sent.\" ? null", "currentNotice === SENT_REQUEST_TEXT || currentNotice === \"Friend request sent.\" ? null"),
};
