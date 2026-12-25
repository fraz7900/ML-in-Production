// Review only: my own faults for T-052 E9d. `from` must be there exactly once.
const AUTH = "session/authController.ts";
const DEL = "screens/DeleteScreen.tsx";
module.exports = {
  // The kept key of a refused sign-in is forgotten by the second request: `Not now` shows the app with a dead key.
  a1: { file: AUTH, from: "    this.rejectionHeld = false;\n    this.deletionEra += 1;", to: "    this.rejectionHeld = false;\n    this.refused = null;\n    this.deletionEra += 1;" },
  // The 30 seconds are counted from the tap, not from giving up.
  a2: { file: AUTH, from: "      this.givenUpAt = this.monotonicNow();\n", to: "", },
  // The date clock instead of the elapsed one.
  a3: [
    { file: AUTH, from: "this.givenUpAt = this.monotonicNow()", to: "this.givenUpAt = this.now().getTime()" },
    { file: AUTH, from: "this.monotonicNow() - this.givenUpAt", to: "this.now().getTime() - this.givenUpAt" },
  ],
  // `Not now` ends every sign-in, refused or not.
  a4: { file: AUTH, from: "if (this.refused !== null) void this.sessionRejected(this.refused);", to: "void this.sessionRejected(this.token()!);" },
  // The wish is kept after `Not now` when nothing was refused.
  a5: { file: AUTH, from: '    if (this.view.deletion !== "unknown") return;\n    this.update({ deletion: null });\n    // Our', to: '    if (this.view.deletion !== "unknown" || this.refused === null) return;\n    this.update({ deletion: null });\n    // Our' },
  // The second request always follows, also without a 401.
  a6: { file: AUTH, from: "if (mayAskAgain && this.rejectionHeld)", to: "if (mayAskAgain)" },
  // The call is looked for only when the screen comes.
  b1: { file: DEL, from: "  }, [calls, sending]);", to: "  }, [calls]);" },
  // A call that is up takes the screen away while the request is still out.
  b2: { file: DEL, from: "      if (!latest.current.sending) latest.current.onCall();", to: "      latest.current.onCall();" },
  // The four of F-T-052-145 (a5, a10, a11, b5 of round 2), put into the code as it is now.
  c1: { file: AUTH, from: "return await this.askDeletion(session, false);", to: "return await this.askDeletion(session, true);" },
  c2: { file: AUTH, from: ' && answer.status === "active") this.accountAlive(era);', to: ") this.accountAlive(era);" },
  c3: { file: AUTH, from: "    this.rejectionHeld = false;\n", to: "" },
  c4: { file: "App.tsx", from: 'question === null ? null : question.kind === "delete" ? (\n          <></>', to: 'question === null ? null : question.kind === "delete" ? (\n          null' },
  // The status line is said only once for the screen: the failure is not heard.
  b3: { file: DEL, from: "  useSpoken(status);", to: "  useSpoken(status, 0);" },
};
