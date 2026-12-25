const BOX = "viewmodel/safetyOutbox.ts";
const ARRIVAL = "ui/useCallArrival.ts";
const CLIENT = "api/client.ts";
const AUTH = "session/authController.ts";
const SCOPE = "sync/sessionScope.ts";
const SHELL = "SignedInApp.tsx";
const SCREEN = "screens/SuspendedScreen.tsx";
const TEXTS = "viewmodel/suspendedTexts.ts";
module.exports = {
  // F-T-053-109: the seven nobody noticed at S9d
  arrivedAnyReport: { file: BOX, from: "      if (flying !== key) continue;\n", to: "" },
  dismissAtId: { file: ARRIVAL, from: "(call !== null && shown.callId !== call)", to: "shown.callId !== call" },
  notAtMount: { file: ARRIVAL, from: "    look();\n", to: "" },
  retryNoAttempt: { file: BOX, from: "    const since = this.attempt(request);\n    const key", to: "    const since = ++this.clock;\n    const key" },
  retryNotSettled: { file: BOX, from: "    this.settled(since);\n", to: "" },
  flyingStays: { file: BOX, from: "      this.arrived.add(since);\n      this.flying.delete(since);\n", to: "      this.arrived.add(since);\n" },
  signOutFlying: { file: BOX, from: "this.older, this.flying, this.arrived,", to: "this.older, this.arrived," },
  // the new code of 106 to 108
  guardEveryPhase: { file: ARRIVAL, from: "if (another || seen !== buttons) since", to: "since" },
  guardOnlyNewCall: { file: ARRIVAL, from: "if (another || seen !== buttons) since", to: "if (another) since" },
  readKeepsMarks: { file: BOX, from: "=== key)) this.unmark(key);\n    }\n    this.publish", to: "=== key)) void key;\n    }\n    this.publish" },
  readUnmarksHeld: { file: BOX, from: "      if (!this.find(personOf(request))?.requests.some((item) => keyOf(item) === key)) this.unmark(key);\n    }\n    this.publish(this.people);", to: "      this.unmark(key);\n    }\n    this.publish(this.people);" },
  orderLost: { file: BOX, from: "    if (marks.at !== undefined) this.written.set(key, marks.at);\n", to: "" },
  openFateLost: { file: BOX, from: "    if (marks.open) this.refused.set(key, false);\n", to: "" },
  // S2a: client
  anyForbidden: { file: CLIENT, from: "if (forbidden && isSuspended(refusal))", to: "if (forbidden)" },
  looseWord: { file: CLIENT, from: 'ErrorBody.safeParse(body).data?.error === "suspended"', to: '(body as { error?: string } | null)?.error === "suspended"' },
  noLimit403: { file: CLIENT, from: "const refusal = forbidden ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS)", to: "const refusal = forbidden ? await readJson(response)" },
  toldLate: { file: CLIENT, from: "      this.options.onSuspended?.(token);\n", to: "      setTimeout(() => this.options.onSuspended?.(token), 0);\n" },
  // S2a: controller
  keyErased: { file: AUTH, from: "    this.bar(null);\n    void this.checkAccount();", to: "    void this.sessionRejected(token);" },
  otherToken: { file: AUTH, from: "if (this.token() !== token || this.view.barred !== null) return;", to: "if (this.view.barred !== null) return;" },
  askEvery403: { file: AUTH, from: "if (this.token() !== token || this.view.barred !== null) return;", to: "if (this.token() !== token) return;" },
  noQuestion: { file: AUTH, from: "    this.bar(null);\n    void this.checkAccount();", to: "    this.bar(null);" },
  olderCounts: { file: AUTH, from: "if (asked !== this.asked || this.token() !== token) return;", to: "if (this.token() !== token) return;" },
  goneSession: { file: AUTH, from: "if (asked !== this.asked || this.token() !== token) return;", to: "if (asked !== this.asked) return;" },
  noAnswerOpens: { file: AUTH, from: "if (barred !== null) this.update({ barred: { ...barred, unanswered: true } });", to: "if (barred !== null) { this.hooks.suspend?.(false); this.update({ barred: null }); }" },
  noAnswerForgets: { file: AUTH, from: "barred: { ...barred, unanswered: true }", to: "barred: { status: null, unanswered: true }" },
  scopeStaysShut: { file: AUTH, from: "      this.hooks.suspend?.(false);\n", to: "" },
  scopeNotShut: { file: AUTH, from: "    if (this.view.barred === null) this.hooks.suspend?.(true);\n", to: "" },
  shownFirst: { file: AUTH, from: "    if (this.view.barred === null) this.hooks.suspend?.(true);\n    this.update({ barred: { status, unanswered: false } });", to: "    const first = this.view.barred === null;\n    this.update({ barred: { status, unanswered: false } });\n    if (first) this.hooks.suspend?.(true);" },
  frontAsksNot: { file: AUTH, from: "    if (this.view.barred !== null) void this.checkAccount();\n    void this.maybeRenew(false);", to: "    void this.maybeRenew(false);" },
  renewalAsksNot: { file: AUTH, from: "      if (this.view.barred !== null) void this.checkAccount();\n      this.track(", to: "      this.track(" },
  signOutBarred: { file: AUTH, from: 'state: { kind: "signingOut", failed: false }, barred: null,', to: 'state: { kind: "signingOut", failed: false },' },
  questionNoDeadline: { file: AUTH, from: "answer = await withDeadline(this.schedule, RENEW_TIMEOUT_MS, (signal) => read(token, signal));", to: "answer = await read(token, new AbortController().signal);" },
  // S2a: scope, box, shell
  newWhileShut: { file: SCOPE, from: "    if (this.suspended) return null;\n", to: "" },
  boxClosed: { file: SCOPE, from: "      if (item.hold !== undefined) continue;\n", to: "" },
  boxHoldsNot: { file: SCOPE, from: "    for (const item of this.objects.values()) item.hold?.(); // first: it lets go of what is closed next\n", to: "" },
  oldKept: { file: SCOPE, from: "      this.objects.delete(key);\n      item.close();", to: "      item.close();" },
  notClosed: { file: SCOPE, from: "      this.objects.delete(key);\n      item.close();", to: "      this.objects.delete(key);" },
  generationSame: { file: SCOPE, from: "    if (!on) return;\n    this.count += 1;", to: "    if (!on) return;" },
  holdOnlySeen: { file: BOX, from: "    this.stopWatchingCall();\n    this.toBox(() => true);", to: "    this.stopWatchingCall();" },
  askEveryClosing: { file: SHELL, from: 'if (status === "closed" && open)', to: 'if (status === "closed")' },
  neverAskClosing: { file: SHELL, from: '          if (status === "closed" && open) onOfflineRef.current?.();\n', to: "" },
  appStaysTillAnswer: { file: "App.tsx", from: "if (view.barred !== null) {", to: "if (view.barred !== null && view.barred.status !== null) {" },
  offlineNotWired: { file: "App.tsx", from: "      onOffline={() => void auth.checkAccount()}\n", to: "" },
  checkNotWired: { file: "App.tsx", from: "onCheck={() => void auth.checkAccount()}", to: "onCheck={() => undefined}" },
  signOutNotWired: { file: "App.tsx", from: "onCheck={() => void auth.checkAccount()} onSignOut={() => void auth.signOut()}", to: "onCheck={() => void auth.checkAccount()} onSignOut={() => undefined}" },
  // S2a2: the screen
  oneStep: { file: SCREEN, from: "onPress={() => setLeaving(true)}", to: "onPress={onSignOut}" },
  noWarning: { file: SCREEN, from: '          <Notice text={SIGN_OUT_WARNING} tone="error" />\n', to: "" },
  warningNotSaid: { file: SCREEN, from: "  useSpoken(leaving ? SIGN_OUT_WARNING : null);\n", to: "" },
  textNotSaid: { file: SCREEN, from: "  useSpoken(text);\n", to: "" },
  textNotLive: { file: SCREEN, from: '<Notice text={text ?? "Loading…"} live />', to: '<Notice text={text ?? "Loading…"} />' },
  noAddressPlace: { file: SCREEN, from: "      <Notice text={CONTACT_ADDRESS} />\n", to: "" },
  dateOnly: { file: TEXTS, from: '{ dateStyle: "long", timeStyle: "short" }', to: '{ dateStyle: "long" }' },
  otherZone: { file: TEXTS, from: '{ dateStyle: "long", timeStyle: "short" }', to: '{ dateStyle: "long", timeStyle: "short", timeZone: "Pacific/Auckland" }' },
  otherLanguage: { file: TEXTS, from: "toLocaleString(undefined,", to: 'toLocaleString("de-DE",' },
};
