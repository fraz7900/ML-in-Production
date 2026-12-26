module.exports={
  "refresh": {
    "file": "screens/DiscoveryScreen.tsx",
    "from": "          refreshDue.current = false;\n          void reread()",
    "to": "          refreshDue.current = false;\n          void Promise.resolve()"
  },
  "busy": {
    "file": "screens/DiscoveryScreen.tsx",
    "from": "        if (refreshDue.current && !browsing.current && pages.current === 1)",
    "to": "        if (refreshDue.current && pages.current === 1)"
  },
  "seq": {
    "file": "viewmodel/askedRequests.ts",
    "from": "readSeq > (doneAt.get(api)?.get(id) ?? 0)",
    "to": "true"
  },
  "notify": {
    "file": "viewmodel/askedRequests.ts",
    "from": "for (const fn of [...(listeners.get(api) ?? [])]) fn();",
    "to": "return;"
  },
  "tap": {
    "file": "screens/ProfileScreen.tsx",
    "from": "startSendingAsked(api, profile.accountId);",
    "to": ""
  },
  "fail": {
    "file": "screens/ProfileScreen.tsx",
    "from": "finishSendingAsked(api, profile.accountId, false);",
    "to": ""
  },
  "accepted": {
    "file": "screens/ProfileScreen.tsx",
    "from": "if (mineOutgoing?.status === \"accepted\") {\n          rememberAsked(api, profile.accountId);",
    "to": "if (mineOutgoing?.status === \"accepted\") {"
  },
  "flight": {
    "file": "viewmodel/askedRequests.ts",
    "from": "!(inFlight.get(api)?.has(id) ?? false)",
    "to": "true"
  },
  "scope": {
    "file": "SignedInApp.tsx",
    "from": "close: () => clearAskedRequests(api)",
    "to": "close: () => undefined"
  },
  "sender": {
    "file": "screens/ProfileScreen.tsx",
    "from": "!sending && (askedNow || listBlocked)",
    "to": "askedNow || listBlocked"
  },
  "reset": {
    "file": "session/authController.ts",
    "from": "this.questions = { out: 0 };",
    "to": ""
  },
  "settle": {
    "file": "session/authController.ts",
    "from": "qs.out -= 1;",
    "to": "this.questions.out -= 1;"
  },
  "overlap": {
    "file": "session/authController.ts",
    "from": "if (this.questions.out > 0) return;",
    "to": ""
  },
  "signout": {
    "file": "session/authController.ts",
    "from": "this.endDoubt();\n    this.sessionEpoch += 1;\n    this.ending",
    "to": "this.sessionEpoch += 1;\n    this.ending"
  },
  "close": {
    "file": "viewmodel/safetyOutbox.ts",
    "from": "this.placeDraft.delete(key);",
    "to": "this.placeDraft.delete(key); this.scopedDrafts.clear();"
  },
  "panel": {
    "file": "ui/ReportPanel.tsx",
    "from": "draftShownAt(target.accountId, place, draftScope)",
    "to": "draftShownAt(target.accountId, place)"
  },
  "fallback": {
    "file": "viewmodel/safetyOutbox.ts",
    "from": "if (this.draft(accountId) === held.text)",
    "to": "if (true)"
  },
  "live": {
    "file": "SignedInApp.tsx",
    "from": "<Notice text={reportNotice} live />",
    "to": "<Notice text={reportNotice} />"
  },
  "thanks": {
    "file": "SignedInApp.tsx",
    "from": "setFormTick((t) => t + 1);",
    "to": "if (outbox.hasOpenForm()) setReportNotice(null); setFormTick((t) => t + 1);"
  }
}