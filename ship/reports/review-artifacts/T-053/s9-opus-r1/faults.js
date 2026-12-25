module.exports = {
  // the box
  signOutKeeps: { file: "viewmodel/safetyOutbox.ts", from: "    this.drafts.clear();\n", to: "" },
  onePlace: { file: "viewmodel/safetyOutbox.ts", from: "else this.drafts.set(accountId, words);", to: "else { this.drafts.clear(); this.drafts.set(accountId, words); }" },
  sharedByAll: { file: "viewmodel/safetyOutbox.ts", from: 'this.drafts.get(accountId) ?? ""', to: 'this.drafts.get(accountId) ?? [...this.drafts.values()][0] ?? ""' },
  dismissKeeps: { file: "viewmodel/safetyOutbox.ts", from: "    if (report !== undefined) this.forgetDraftOf(report);\n", to: "" },
  dismissAll: { file: "viewmodel/safetyOutbox.ts", from: "if (report !== undefined) this.forgetDraftOf(report);", to: "this.drafts.delete(accountId);" },
  noPublish: { file: "viewmodel/safetyOutbox.ts", from: "else this.drafts.set(accountId, words);\n    this.publish(this.people);", to: "else this.drafts.set(accountId, words);" },
  // the form
  noTextSent: { file: "ui/ReportPanel.tsx", from: '...(text === "" ? {} : { text }),', to: "" },
  allRefusedAreWords: { file: "ui/ReportPanel.tsx", from: 'error.code === "invalid_request" || error.code === "bad_request"', to: 'error.code !== "network"' },
  noBadRequest: { file: "ui/ReportPanel.tsx", from: ' || error.code === "bad_request"', to: "" },
  ownNotEmptied: { file: "ui/ReportPanel.tsx", from: '      setOwn("");\n', to: "" },
  closeOnOwnTyped: { file: "ui/ReportPanel.tsx", from: "outbox === null ? latestWords.current : outbox.draft", to: 'outbox === null ? "" : outbox.draft' },
  tapsNotKept: { file: "ui/ReportPanel.tsx", from: "contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps=\"handled\"", to: "contentContainerStyle={{ gap: 8 }}" },
  panelNoShrink: { file: "ui/ReportPanel.tsx", from: "flexGrow: 0, flexShrink: 1", to: "flexGrow: 0, flexShrink: 0" },
  // the field
  noAnnounceGuard: { file: "ui/ReportWords.tsx", from: "left > 0 && ", to: "" },
  autofill: { file: "ui/ReportWords.tsx", from: '        importantForAutofill="no"\n', to: "" },
  small: { file: "ui/ReportWords.tsx", from: "minHeight: 96", to: "minHeight: 20" },
  endless: { file: "ui/ReportWords.tsx", from: ", maxHeight: 200", to: "" },
  // the screens
  closeAnyCall: { file: "ui/CallLayer.tsx", from: 'key === "dismiss" && runtime', to: "runtime" },
  practiceScrollsTwice: { file: "ui/CallLayer.tsx", from: "scrolls={model.time === undefined}", to: "scrolls" },
  screenFill: { file: "ui/kit.tsx", from: "  fill: { flex: 1 },\n", to: "  fill: {},\n" },
  screenTaps: { file: "ui/kit.tsx", from: ' keyboardShouldPersistTaps="handled"', to: "" },
  callFill: { file: "ui/CallOverlay.tsx", from: "fill: { flex: 1, gap: 16 }", to: "fill: { gap: 16 }" },
};
