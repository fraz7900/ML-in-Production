// Review only: older faults put in the words of this head, and the app's own hand-over of the count (663).
const PROF = "screens/ProfileScreen.tsx";
const DISC = "screens/DiscoveryScreen.tsx";
const LOAD = "hooks/loaderStore.ts";
module.exports = {
  a4x: { file: "session/appOwner.ts", from: "controller?.currentAsked() ?? 0", to: "0" },
  p2x: { file: PROF, from: "      outgoingReads.current.invalidate();\n      rememberAsked(", to: "      rememberAsked(" },
  p8x: { file: PROF, from: "        outgoingReads.current.invalidate();\n        setSent(true);\n        setNotice(CONFLICT", to: "        setSent(true);\n        setNotice(CONFLICT" },
  p6x: { file: PROF, from: "        setNotice((currentNotice) => (currentNotice === SENT_REQUEST_TEXT || currentNotice === \"Friend request sent.\" ? null : currentNotice));\n", to: "" },
  p13x: { file: PROF, from: "        setNotice(CONFLICT_NEUTRAL_TEXT);\n        setAsking(false);\n", to: "        setNotice(CONFLICT_NEUTRAL_TEXT);\n" },
  p3x: { file: PROF, from: "      rememberAsked(api, profile.accountId);\n      setSent(true);\n      setNotice(\"Friend", to: "      setSent(true);\n      setNotice(\"Friend" },
  d4x: { file: DISC, from: "      pendingBrowseError.current = null;\n      if (cursor !== undefined && list", to: "      if (cursor !== undefined && list" },
  d11x: { file: DISC, from: "      pendingBrowseError.current = null;\n      listCursor.current = page", to: "      listCursor.current = page" },
  f1x: { file: DISC, from: "      if (refreshDue.current && !browsing.current && pages.current === 1) {\n        refreshDue.current = false;\n        void reread().catch(() => undefined);\n      }\n    } catch", to: "    } catch" },
  f2x: { file: DISC, from: "    browsing.current = false;\n    refreshDue.current = false;\n    pend", to: "    pend" },
  l1x: { file: LOAD, from: "if (options?.silent === true && this.snapshot.data !== null && this.pendingError === null) {", to: "if (options?.silent === true && this.pendingError === null) {" },
  r2x: { file: "screens/RequestsScreen.tsx", from: "      recordChange(request);", to: "" },
  t4x: { file: "SignedInApp.tsx", from: "      if (!friends.loading) pendingLanding.current = null;\n      return;\n    }\n", to: "      return;\n    }\n" },
};
