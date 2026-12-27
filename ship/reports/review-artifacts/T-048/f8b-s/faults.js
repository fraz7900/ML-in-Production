// Review only (F8, O): my planted faults in the changed product lines, one key at a time.
const panel = (from, to) => ({ file: "ui/ReportPanel.tsx", from, to });
const box = (from, to) => ({ file: "viewmodel/safetyOutbox.ts", from, to });
module.exports = {
  // Not a fault: the repair I advise for 835, to see that it is enough and breaks nothing.
  advice835: box(
    "    if (draft === undefined) return;\n    const scopeKey = draftKeyOf(request.report);\n    const current = this.scopedDrafts.get(scopeKey);\n    // Identical words retyped in the sending form are also covered by a successful receipt.\n    const done = sent && current?.words.trim() === request.report.text ? current : draft;\n",
    "    const scopeKey = draftKeyOf(request.report);\n    const current = this.scopedDrafts.get(scopeKey);\n    // Identical words retyped in the sending form are also covered by a successful receipt.\n    const done = sent && current?.words.trim() === request.report.text ? current : draft;\n    if (done === undefined) return;\n",
  ),
  // 1: the words an inherited fallback gave are not noted: only a draft of the form's own is.
  o_inheritedNotNoted: box("this.scopedDrafts.get(draftKeyOf(request.report)) ?? this.drafts.get(personOf(request));", "this.scopedDrafts.get(draftKeyOf(request.report));"),
  // 2: "Close" in the box counts as a receipt: it also drops equal words typed again since.
  o_closeCountsAsSent: box("if (report !== undefined) this.forgetDraftOf(report);", "if (report !== undefined) this.forgetDraftOf(report, true);"),
  // 3: a report from a call is handed on as unseen also while the call's own form says the thanks.
  o_callAlwaysUnseen: panel('thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)', 'thank && ((request.kind === "report" && blockFailureSeen !== undefined) || (!seen && blockFailureSeen === undefined))'),
  // 4: the person's fallback is not forgotten after a success.
  o_fallbackKept: box("if (this.drafts.get(person) === done) this.forgetDraft(person);", "if (!sent && this.drafts.get(person) === done) this.forgetDraft(person);"),
  // 5: the late snapshot forgets the reason that was sent.
  o_snapshotNoWords: panel('const afterWords = cleared ? "" : (request.report.text ?? "");', 'const afterWords = "";'),
};
