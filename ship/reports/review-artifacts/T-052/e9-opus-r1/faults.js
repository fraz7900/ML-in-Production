// Review only: my own faults for T-052 E9 and T-053 S2b. `from` must be there exactly once.
const AUTH = "session/authController.ts";
const ASK = "ui/useLeaveQuestion.ts";
const DEL = "screens/DeleteScreen.tsx";
module.exports = {
  // E9a: request and sign-in
  a1: { file: AUTH, from: 'remove === undefined || this.view.deletion === "sending") return;', to: "remove === undefined) return;" },
  a2: { file: AUTH, from: 'if (this.view.deletion === "sending") return; // the deletion', to: "// the deletion" },
  a3: { file: AUTH, from: '    if (this.view.deletion === "sending") {\n      this.rejectionHeld = true;\n      return;\n    }\n', to: "" },
  a4: { file: AUTH, from: "if (held) await this.sessionRejected(sessionToken);", to: "" },
  a5: { file: AUTH, from: "    this.rejectionHeld = false;\n    this.update({ deletion: \"sending\" });", to: "    this.update({ deletion: \"sending\" });" },
  a6: { file: AUTH, from: 'void this.hooks.ending(session, "rejected").catch(() => undefined); // closes the scope at once: nothing is sent', to: "" },
  a7: { file: AUTH, from: "    await this.eraseStoredSession(null);\n  }\n\n  /** \"Keep my account\"", to: "    await this.eraseStoredSession(session);\n  }\n\n  /** \"Keep my account\"" },
  a8: { file: AUTH, from: "      this.farewell = null;\n", to: "" },
  a9: { file: AUTH, from: "this.farewell?.failed ?? STORAGE_CLEAR_TEXT", to: "STORAGE_CLEAR_TEXT" },
  a10: { file: AUTH, from: "if (!isServerUnauthorized(failure)) return await this.deletionUnanswered(sessionToken);", to: "" },
  a11: { file: AUTH, from: "if (reply === TIMEOUT) return await this.deletionUnanswered(sessionToken);", to: "if (reply === TIMEOUT) return;" },
  a12: { file: AUTH, from: "busy: true, error: null, goodNews: false", to: "busy: true, error: null" },
  a13: { file: AUTH, from: "    this.ending = session;\n    void this.hooks", to: "    void this.hooks" },
  a14: { file: AUTH, from: "    this.cancelCheck();\n    this.sessionEpoch += 1;\n    this.farewell", to: "    this.sessionEpoch += 1;\n    this.farewell" },
  a15: { file: "session/appOwner.ts", from: "api.forSession(token, ownCalls).deleteAccount(signal)", to: "api.forSession(token).deleteAccount(signal)" },
  a16: { file: "api/client.ts", from: "      response: AccountDeleted,\n      expectedStatus: 200,", to: "      response: AccountDeleted," },
  a17: { file: AUTH, from: "const DELETE_ACCOUNT_TIMEOUT_MS = 10_000;", to: "const DELETE_ACCOUNT_TIMEOUT_MS = 30_000;" },
  // No fault: the repair I propose for F-T-052-111. A 401 that comes while nobody knows asks the deletion once more, same key.
  fix1: [
    { file: AUTH, from: "    this.update({ deletion: held ? null : \"unknown\" });\n    if (held) await this.sessionRejected(sessionToken);", to: "    this.update({ deletion: \"unknown\" });\n    if (held) await this.deleteAccount();" },
    { file: AUTH, from: "    this.cancelCheck();\n    this.sessionEpoch += 1;\n    const ending = this.view.state.session;", to: "    if (this.view.deletion === \"unknown\") return void this.deleteAccount();\n    this.cancelCheck();\n    this.sessionEpoch += 1;\n    const ending = this.view.state.session;" },
  ],
  // E9b1: the screen
  b1: { file: DEL, from: "if (at - came.current >= CALL_TAP_GUARD_MS || at < came.current) onDelete();", to: "onDelete();" },
  b2: { file: DEL, from: "|| at < came.current", to: "" },
  b3: { file: DEL, from: "if (!latest.current.sending) latest.current.onKeep();", to: "latest.current.onKeep();" },
  b4: { file: DEL, from: "if (!latest.current.sending) latest.current.onCall();", to: "latest.current.onCall();" },
  b5: { file: DEL, from: "    if (up) wins();\n", to: "" },
  b6: { file: DEL, from: 'useSpoken(DELETE_SENTENCES.join("\\n"));', to: "" },
  b7: { file: DEL, from: "  useSpoken(status);\n", to: "" },
  b8: { file: DEL, from: "onPress={onKeep} disabled={sending}", to: "onPress={onKeep}" },
  b9: { file: DEL, from: "onPress={remove} disabled={sending} busy={sending}", to: "onPress={remove}" },
  b10: { file: DEL, from: "text={shown ? sentence : null}", to: "text={sentence}" },
  b11: { file: DEL, from: "text={shown ? status : null}", to: "text={null}" },
  b12: { file: DEL, from: "<Notice text={contactLine(CONTACT_ADDRESS)} selectable />", to: "" },
  // E9b2: the entrances
  c1: { file: ASK, from: "return deletion !== null || (barred", to: "return (barred" },
  c2: { file: ASK, from: "if (open.current === expected && stillAsked(expected, latestView())) run();", to: "run();" },
  c3: { file: "App.tsx", from: "if (!callUp()) askDelete();", to: "askDelete();" },
  c4: { file: "App.tsx", from: "          auth.forgetDeletion();\n", to: "" },
  c5: { file: "App.tsx", from: ".then(() => callUp() && leaving.act(question, leaving.close)())", to: "" },
  c6: { file: "App.tsx", from: "return deleteScreen ?? <SuspendedScreen", to: "return <SuspendedScreen" },
  c7: { file: "App.tsx", from: "notice={unknown ? DELETE_UNKNOWN_TEXT : view.notice}", to: "notice={view.notice}" },
  c8: { file: "App.tsx", from: "calls={view.barred === null ? calls() : null}", to: "calls={null}" },
  c9: { file: "App.tsx", from: "onDelete={leaving.confirm(question, askDelete)}", to: "onDelete={leaving.act(question, leaving.close)}" },
  // S2b
  d1: { file: AUTH, from: "const without = this.view.invited ? CODE_MISSING_TEXT : null;", to: "const without = null;" },
  // The five that no test saw in the last review (F-T-051-105, F-T-048-412)
  e1: { file: "hooks/useLoader.ts", from: "      stop();\n", to: "" },
  e2: { file: "session/updateNotice.ts", from: "return () => void whenGone.delete(listener);", to: "return () => undefined;" },
  e3: { file: "session/updateNotice.ts", from: 'if (state === "none") for', to: 'if (state !== "shown") for' },
  e4: { file: AUTH, from: "error: invitation === undefined ? without : CODE_REFUSED_TEXT", to: "error: this.view.invited ? CODE_REFUSED_TEXT : null" },
  e5: { file: "SignedInApp.tsx", from: "outbox={outbox} covered={covered}", to: "outbox={outbox} covered={cover !== null}" },
  d2: { file: "viewmodel/contact.ts", from: "Questions? Write to ", to: "Questions? Email " },
};
