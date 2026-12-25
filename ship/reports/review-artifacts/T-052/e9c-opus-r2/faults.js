// Review only: my own faults for T-052 E9c. `from` must be there exactly once.
const AUTH = "session/authController.ts";
const ASK = "ui/useLeaveQuestion.ts";
const DEL = "screens/DeleteScreen.tsx";
const UNKNOWN = '    if (this.view.deletion === "unknown") return this.deleteAccount();\n';
module.exports = {
  // a: the controller
  a1: { file: AUTH, from: UNKNOWN, to: "" },
  a2: { file: AUTH, from: UNKNOWN, to: "    return this.deleteAccount();\n" },
  a3: { file: AUTH, from: "if (this.rejectionHeld && this.view.deletion", to: "if (this.view.deletion" },
  a4: { file: AUTH, from: 'this.rejectionHeld && this.view.deletion === "unknown" && this.token() === session.sessionToken', to: "this.rejectionHeld" },
  a5: { file: AUTH, from: 'if (this.rejectionHeld && this.view.deletion === "unknown" && this.token() === session.sessionToken) await', to: 'while (this.rejectionHeld && this.view.deletion === "unknown" && this.token() === session.sessionToken) await' },
  a6: { file: AUTH, from: 'if (era === this.deletionEra && this.view', to: "if (this.view" },
  a7: { file: AUTH, from: "      this.deletionEra += 1;\n      return this.update", to: "      return this.update" },
  a8: { file: AUTH, from: "    this.deletionEra += 1;\n    this.update({ deletion: \"sending\" });", to: "    this.update({ deletion: \"sending\" });" },
  a9: { file: AUTH, from: "      this.accountAlive(era);\n      this.update({ state", to: "      this.update({ state" },
  a10: { file: AUTH, from: ' && answer.status === "active") this.accountAlive(era);', to: ") this.accountAlive(era);" },
  a11: { file: AUTH, from: "    this.rejectionHeld = false;\n", to: "" },
  a12: { file: AUTH, from: "    this.ending = session;\n    void this.hooks", to: "    void this.hooks" },
  a13: { file: AUTH, from: "      this.farewell = null;\n", to: "" },
  a14: { file: AUTH, from: "this.farewell === null ? STORAGE_CLEAR_TEXT : DELETED_UNERASED_TEXT", to: "STORAGE_CLEAR_TEXT" },
  a15: { file: AUTH, from: '  forgetDeletion(): void {\n    if (this.view.deletion === "unknown") this.update({ deletion: null });', to: "  forgetDeletion(): void {" },
  a16: { file: AUTH, from: 'if (session === null || this.view.deletion === "sending") return;', to: "if (session === null) return;" },
  a17: { file: "viewmodel/deletionTexts.ts", from: "return eraseBy.slice(0, 10);", to: 'return "";' },
  // No fault: the repairs I propose for F-T-052-134 and 141 to 144, tried together.
  fix1: [
    // 142: the second request follows without a word in between.
    { file: AUTH, from: "    await this.askDeletion(session);\n    // A 401", to: "    await this.askDeletion(session, true);\n    // A 401" },
    { file: AUTH, from: "private async askDeletion(session: StoredSession)", to: "private async askDeletion(session: StoredSession, again = false)" },
    { file: AUTH, from: "    if (answer === TIMEOUT) {\n      this.deletionEra += 1;", to: "    if (answer === TIMEOUT) {\n      if (again && this.rejectionHeld) return await this.askDeletion(session);\n      this.unansweredAt = this.monotonicNow();\n      this.deletionEra += 1;" },
    // 143: a good answer counts only when it was asked 30 seconds after the request was given up.
    { file: AUTH, from: "  private deletionEra = 0;\n", to: "  private deletionEra = 0;\n  private unansweredAt = Number.NEGATIVE_INFINITY;\n  private refusedToken: string | null = null;\n  private eraNow(): number {\n    return this.monotonicNow() - this.unansweredAt >= 30_000 ? this.deletionEra : -1;\n  }\n" },
    { file: AUTH, from: "    const asked = (this.asked += 1);\n    const era = this.deletionEra;", to: "    const asked = (this.asked += 1);\n    const era = this.eraNow();" },
    { file: AUTH, from: "    const token = session.sessionToken;\n    const era = this.deletionEra;", to: "    const token = session.sessionToken;\n    const era = this.eraNow();" },
    // 144: `Not now` after our own 401 was heard ends the sign-in at once.
    { file: AUTH, from: '    if (this.view.deletion === "sending") {\n      this.rejectionHeld = true;', to: '    if (this.view.deletion !== null) this.refusedToken = rejectedToken;\n    if (this.view.deletion === "sending") {\n      this.rejectionHeld = true;' },
    { file: AUTH, from: '  forgetDeletion(): void {\n    if (this.view.deletion === "unknown") this.update({ deletion: null });', to: '  forgetDeletion(): void {\n    if (this.view.deletion !== "unknown") return;\n    this.update({ deletion: null });\n    if (this.refusedToken !== null) void this.sessionRejected(this.refusedToken);' },
    // 141: a call that is up when the request has ended wins, whoever started the request.
    { file: DEL, from: "  }, [calls]);", to: "  }, [calls, sending]);" },
    // 134: the sentences are said once for each coming of the screen.
    { file: DEL, from: 'useSpoken(sentences.join("\\n"));', to: 'useSpoken(sentences.join("\\n"), 0);' },
  ],
  // b: the screens
  b1: { file: "App.tsx", from: 'if (auth.getView().deletion !== "sending") run();', to: "run();" },
  b2: { file: "App.tsx", from: 'if (auth.getView().deletion !== "sending") run();', to: 'if (view.deletion !== "sending") run();' },
  b3: { file: "App.tsx", from: 'callsOut={view.deletion === "sending"}', to: "callsOut={false}" },
  b4: { file: "App.tsx", from: "deleteScreen === null ? <SuspendedScreen", to: "true ? <SuspendedScreen" },
  b5: { file: "App.tsx", from: 'question === null ? null : question.kind === "delete" ? (\n          <></>', to: 'question === null ? null : question.kind === "delete" ? (\n          null' },
  b6: { file: "App.tsx", from: "[unknown ? DELETE_UNKNOWN_TEXT : null, view.notice]", to: "[unknown ? DELETE_UNKNOWN_TEXT : view.notice]" },
  b7: { file: "App.tsx", from: ".then(() => callUp() && leaving.act(question, leaving.putAside)())", to: "" },
  b8: { file: "App.tsx", from: "barred={view.barred !== null}\n", to: "\n" },
  b9: { file: "App.tsx", from: "              auth.forgetDeletion();\n", to: "" },
  b10: { file: ASK, from: "      setAside(true);\n", to: "" },
  b11: { file: ASK, from: '  if (aside && view.deletion !== "unknown") setAside(false);\n', to: "" },
  b12: { file: ASK, from: "if (view.deletion && !aside", to: "if (false && !aside" },
  b13: { file: DEL, from: 'deletion === "unknown" ? NOT_NOW_INSTEAD : KEEP_ACCOUNT', to: "KEEP_ACCOUNT" },
  b14: { file: "ui/SaidError.tsx", from: "  useSpoken(text);\n", to: "" },
  b15: { file: "ui/CallOverlay.tsx", from: 'importantForAccessibility={unreachable ? "no-hide-descendants" : "auto"}', to: "" },
  b16: { file: "App.tsx", from: '<View key="delete" style={StyleSheet.absoluteFill}>', to: '<View key={view.barred === null ? "delete" : "barred"} style={StyleSheet.absoluteFill}>' },
  b17: { file: ASK, from: "return deletion !== null || (barred", to: "return (barred" },
};
