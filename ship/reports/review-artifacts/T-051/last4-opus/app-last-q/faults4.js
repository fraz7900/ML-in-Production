// Review only: each changed product line of 258e6b2f..de22ac49 taken back, one at a time. "fix*" are possible repairs, not faults.
const APP = "SignedInApp.tsx";
const LOAD = "hooks/loaderStore.ts";
const DISC = "screens/DiscoveryScreen.tsx";
const PROF = "screens/ProfileScreen.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
module.exports = {
  // SignedInApp
  a1: { file: APP, from: "    editDirtyRef.current = dirty;\n", to: "" },
  a2: [
    { file: APP, from: "  const editDirtyRef = useRef(false);\n  const updateEditDirty = (dirty: boolean) => {\n    editDirtyRef.current = dirty;\n  };\n", to: "  const [editDirty, updateEditDirty] = useState(false);\n" },
    { file: APP, from: "editingProfile && editDirtyRef.current", to: "editingProfile && editDirty" },
  ],
  a3: { file: APP, from: "    const mine = (editSession.current += 1);\n    updateEditDirty(false);\n", to: "    const mine = (editSession.current += 1);\n" },
  a4: { file: APP, from: "    editSession.current += 1;\n    updateEditDirty(false);\n", to: "    editSession.current += 1;\n" },
  a5: { file: APP, from: "onDirtyChange={updateEditDirty}", to: "" },
  // loaderStore
  o1: { file: LOAD, from: "          const stillLoading = this.inFlight.size > 0;\n          if (this.snapshot.loading !== stillLoading) this.update({ loading: stillLoading });\n          return;\n        }\n        this.answered = request;", to: "          return;\n        }\n        this.answered = request;" },
  o2: { file: LOAD, from: "          const stillLoading = this.inFlight.size > 0;\n          if (this.snapshot.loading !== stillLoading) this.update({ loading: stillLoading });\n          return;\n        }\n        if (options?.silent", to: "          return;\n        }\n        if (options?.silent" },
  // DiscoveryScreen
  d1: { file: DISC, from: "    refreshDue.current = false;\n    pendingBrowseError.current = null;\n    pages.current = 0;", to: "    refreshDue.current = false;\n    pages.current = 0;" },
  d2: { file: DISC, from: "    browsing.current = true;\n    pendingBrowseError.current = null;\n", to: "    browsing.current = true;\n" },
  d3: { file: DISC, from: "      if (latest.current.isCurrent(mine)) browsing.current = false;\n", to: "" },
  d4: { file: DISC, from: "      browsing.current = false;\n      pendingBrowseError.current = null;\n      pages.current = cursor", to: "      browsing.current = false;\n      pages.current = cursor" },
  d5: { file: DISC, from: "      if (isNewest) browsing.current = false;\n", to: "      if (shouldReport) browsing.current = false;\n" },
  d6: { file: DISC, from: "        pendingBrowseError.current = null;\n        setError(messageFor(failure));", to: "        setError(messageFor(failure));" },
  d7: { file: DISC, from: "      } else if (isNewest) {\n        pendingBrowseError.current = messageFor(failure);\n      }", to: "      }" },
  d8: { file: DISC, from: "refreshDue.current && !browsing.current && pages.current === 1", to: "refreshDue.current && pages.current === 1" },
  d9: { file: DISC, from: "      if (browsing.current) {\n        // Overtaken by an in-flight Browse or Show more: never alter the list underneath it (F-T-052-497).\n        refreshDue.current = true;\n        return;\n      }\n", to: "" },
  d10: { file: DISC, from: "        // Overtaken by an in-flight Browse or Show more: never alter the list underneath it (F-T-052-497).\n        refreshDue.current = true;\n", to: "" },
  d11: { file: DISC, from: "      pendingBrowseError.current = null;\n      setList(appendPage(EMPTY_DISCOVERY, withoutBlocked(page)));", to: "      setList(appendPage(EMPTY_DISCOVERY, withoutBlocked(page)));" },
  d12: { file: DISC, from: "        setError(pendingBrowseError.current);\n", to: "" },
  d13: { file: DISC, from: "        setError(pendingBrowseError.current);\n        pendingBrowseError.current = null;\n", to: "        setError(pendingBrowseError.current);\n" },
  f1: { file: DISC, from: "      if (refreshDue.current && pages.current === 1) {\n        refreshDue.current = false;\n        void reread().catch(() => undefined);\n      }\n    } catch", to: "    } catch" },
  // ProfileScreen
  p1: { file: PROF, from: "    checkOutgoing();\n", to: "" },
  p2: { file: PROF, from: "!mounted.current || !outgoingReads.current.isCurrent(mine) || !Array", to: "!mounted.current || !Array" },
  p3: { file: PROF, from: "r.to === profile.accountId && r.status", to: "r.status" },
  p4: { file: PROF, from: "&& r.status === \"pending\"", to: "" },
  p5: { file: PROF, from: "        setSent(standing);\n", to: "        if (standing) setSent(true);\n" },
  p6: { file: PROF, from: "        if (!standing) setNotice(", to: "        if (false) setNotice(" },
  p7: { file: PROF, from: "      outgoingReads.current.invalidate();\n      setSent(true);\n      setNotice(\"Friend", to: "      setSent(true);\n      setNotice(\"Friend" },
  p8: { file: PROF, from: "        outgoingReads.current.invalidate();\n        setSent(true);\n        setNotice(SENT", to: "        setSent(true);\n        setNotice(SENT" },
  p9: { file: PROF, from: "failure instanceof ApiError && failure.code === \"conflict\"", to: "false" },
  p10: { file: PROF, from: "notice ?? SENT_REQUEST_TEXT", to: "notice" },
  p11: { file: PROF, from: "                        pressOffer.current = null;\n                        setQuestionKey(item.key);", to: "                        setQuestionKey(item.key);" },
  p12: { file: PROF, from: "                          pressOffer.current = null;\n                          setChoiceKey(item.key);", to: "                          setChoiceKey(item.key);" },
  p13: { file: PROF, from: "        setNotice(SENT_REQUEST_TEXT);\n        setAsking(false);\n", to: "        setNotice(SENT_REQUEST_TEXT);\n" },
  // ProfileSetupScreen
  s1: { file: SETUP, from: "handleBack === undefined || askingLeave ? null", to: "askingLeave ? null" },
  s2: { file: SETUP, from: "handleBack === undefined || askingLeave ? null", to: "handleBack === undefined ? null" },
  s3: { file: SETUP, from: "{handleBack === undefined || askingLeave ? null : <SetupBack onPress={handleBack} />}", to: "" },
  // the three breaks left of F-T-054-75, and those named by F-T-052-457 (the code is unchanged there)
  l41: { file: APP, from: "maxFontSizeMultiplier={1.3}", to: "maxFontSizeMultiplier={3}" },
  l3f: { file: "ui/kit.tsx", from: "borderWidth: 2, paddingVertical: space.small - 1, paddingHorizontal: space.medium - 1 }", to: "borderWidth: 2 }" },
  l37: { file: PROF, from: "<Text style={look.strong}>{DISCOVERY_LABELS.chooseIntro}</Text>", to: "" },
  // one possible repair of S3: a next page is added only to the list whose end it was asked for
  fixS3: { file: DISC, from: "      setList((current) => appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, withoutBlocked(page)));", to: "      setList((current) => (cursor !== undefined && current.nextCursor !== cursor ? current : appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, withoutBlocked(page))));" },
};
