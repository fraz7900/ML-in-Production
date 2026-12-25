const APP = "App.tsx";
const AUTH = "session/authController.ts";
const CLIENT = "api/client.ts";
const OWNER = "session/appOwner.ts";
const SIGNED = "SignedInApp.tsx";
const LEAVE = "ui/useLeaveQuestion.ts";
const CONFIRM = "screens/ConfirmScreen.tsx";
const SIGNOUT = "screens/SignOutQuestion.tsx";
const REGISTER = "screens/RegisterScreen.tsx";
const WORDS = "viewmodel/register.ts";
const TEXTS = "viewmodel/accountTexts.ts";
const SUSPENDED = "screens/SuspendedScreen.tsx";
const COUNT = "(answer === TIMEOUT ? asked !== this.asked : asked < this.countsFrom)";
module.exports = {
  // F-T-053-161: the four of last time
  x161_guardFirstTimeOnly: { file: SUSPENDED, from: "    leftAt.current = now();\n", to: "    if (leftAt.current === 0) leftAt.current = now();\n" },
  x161_olderFailureSpeaks: { file: AUTH, from: COUNT, to: "(answer !== TIMEOUT && asked < this.countsFrom)" },
  x161_saidAtTheTap: { file: SUSPENDED, from: "    setBusy(true);\n", to: "    setBusy(true);\n    setChecked({ count: checked.count + 1, before: text });\n" },
  x161_appDoesNotWait: { file: APP, from: "onCheck={() => auth.checkAccount()}", to: "onCheck={async () => void auth.checkAccount()}" },
  // S5a1
  a1_yearBelow363: { file: AUTH, from: "RENEW_BELOW_MS = 364 * DAY_MS", to: "RENEW_BELOW_MS = 363 * DAY_MS" },
  a1_yearBelow365: { file: AUTH, from: "RENEW_BELOW_MS = 364 * DAY_MS", to: "RENEW_BELOW_MS = 365 * DAY_MS" },
  a1_noUpper: { file: AUTH, from: "RENEW_ABOVE_MS = 366 * DAY_MS", to: "RENEW_ABOVE_MS = 100000 * DAY_MS" },
  a1_upperTooLow: { file: AUTH, from: "RENEW_ABOVE_MS = 366 * DAY_MS", to: "RENEW_ABOVE_MS = 365 * DAY_MS - 1" },
  a1_wrongWords: { file: TEXTS, from: "Most people will no longer see your profile.", to: "Nobody will see your profile." },
  // S5a2
  a2_signOutAtOnce: { file: APP, from: 'onSignOut={() => leaving.ask({ kind: "signOut", token: sessionToken })}', to: "onSignOut={() => void auth.signOut()}" },
  a2_giveUpAtOnce: { file: APP, from: 'onPress={() => leaving.ask({ kind: "giveUp" })}', to: "onPress={() => void auth.startOver()}" },
  a2_stayAskedNoCheck: { file: LEAVE, from: "if (open.current !== expected || !stillAsked(expected, latestView())) return;", to: "" },
  a2_onlyOpenCheck: { file: LEAVE, from: "open.current !== expected || !stillAsked(expected, latestView())", to: "open.current !== expected" },
  a2_onlyStillAsked: { file: LEAVE, from: "open.current !== expected || !stillAsked(expected, latestView())", to: "!stillAsked(expected, latestView())" },
  a2_otherAccount: { file: LEAVE, from: " && state.session.sessionToken === question.token", to: "" },
  a2_barredForgotten: { file: LEAVE, from: " && barred === null;", to: ";" },
  a2_comesBack: { file: LEAVE, from: "if (asked !== null && question === null) show(null);", to: "" },
  a2_twice: { file: LEAVE, from: "      show(null);\n      leave();", to: "      leave();" },
  a2_noGuard: { file: CONFIRM, from: "if (at - came.current >= CALL_TAP_GUARD_MS || at < came.current) onGo();", to: "void at; onGo();" },
  a2_clockBackDead: { file: CONFIRM, from: " || at < came.current", to: "" },
  a2_keepGuarded: { file: CONFIRM, from: "onPress={onKeep}", to: "onPress={() => { if (now() - came.current >= CALL_TAP_GUARD_MS) onKeep(); }}" },
  a2_notSpokenIos: { file: CONFIRM, from: "  useSpoken(text);\n", to: "" },
  a2_notLive: { file: CONFIRM, from: "text={shown ? text : null} live", to: "text={shown ? text : null}" },
  a2_textAtOnce: { file: CONFIRM, from: "text={shown ? text : null} live", to: "text={text} live" },
  a2_tryAgainOnlyCloses: { file: APP, from: "onKeep={tryAgain}", to: "onKeep={leaving.close}" },
  a2_reachableUnder: { file: SIGNED, from: "const covered = cover !== null;", to: "const covered = false;" },
  a2_reachableUnderChat: { file: SIGNED, from: "panel={reported !== null || covered}>\n          <ChatScreen", to: "panel={reported !== null}>\n          <ChatScreen" },
  a2_reachableUnderSetup: { file: SIGNED, from: "<Underneath calls={null} panel={covered}>\n          {catalog", to: "<Underneath calls={null} panel={false}>\n          {catalog" },
  a2_reachableUnderWait: { file: SIGNED, from: "<Underneath calls={null} panel={covered}>\n          <WaitScreen", to: "<Underneath calls={null} panel={false}>\n          <WaitScreen" },
  a2_notDrawnInChat: { file: SIGNED, from: "        {callLayer}\n        {question}\n", to: "        {callLayer}\n" },
  a2_notDrawnInWait: { file: SIGNED, from: "        </Underneath>\n        {question}\n      </View>\n    );\n  }\n\n  // No confirmed", to: "        </Underneath>\n      </View>\n    );\n  }\n\n  // No confirmed" },
  // S5a3
  a3_callUnderIt: { file: SIGNOUT, from: "if (next && !up) stay.current();", to: "" },
  a3_everyChange: { file: SIGNOUT, from: "if (next && !up) stay.current();", to: "stay.current();" },
  a3_alsoRunning: { file: SIGNOUT, from: "if (next && !up) stay.current();", to: "if (next) stay.current();" },
  a3_upForgotten: { file: SIGNOUT, from: "      up = next;\n", to: "" },
  a3_startDown: { file: SIGNOUT, from: "let up = overlayShown(calls.snapshot());", to: "let up = false;" },
  a3_callEndsIt: { file: SIGNOUT, from: "if (next && !up) stay.current();", to: "if (next !== up) stay.current();" },
  a3_noCalls: { file: APP, from: "calls={calls()} onStay", to: "calls={null} onStay" },
  // S5a4
  a4_two: { file: SIGNED, from: "REFUSALS_BEFORE_ASKING = 3", to: "REFUSALS_BEFORE_ASKING = 2" },
  a4_four: { file: SIGNED, from: "REFUSALS_BEFORE_ASKING = 3", to: "REFUSALS_BEFORE_ASKING = 4" },
  a4_everyLater: { file: SIGNED, from: "++refusals === REFUSALS_BEFORE_ASKING", to: "++refusals >= REFUSALS_BEFORE_ASKING" },
  a4_openNotReset: { file: SIGNED, from: "            refusals = 0;\n            practiceRef", to: "            practiceRef" },
  a4_countsOpenClose: { file: SIGNED, from: 'status === "closed" && !open && ++refusals', to: 'status === "closed" && ++refusals' },
  a4_unansweredNotAgain: { file: SIGNED, from: "if (!answered) refusals = 0;", to: "" },
  a4_answeredAgain: { file: SIGNED, from: "if (!answered) refusals = 0;", to: "refusals = 0;" },
  a4_notWired: { file: APP, from: "onRefused={() => auth.renewNow(sessionToken)}", to: "" },
  a4_withinHourHeld: { file: AUTH, from: "if (this.renewAttempt === null) this.lastRenewAttempt = null;", to: "" },
  a4_forgetsRunning: { file: AUTH, from: "if (this.renewAttempt === null) this.lastRenewAttempt = null;", to: "this.lastRenewAttempt = null;" },
  a4_oldToken: { file: AUTH, from: "if (this.token() !== token) return Promise.resolve(true);", to: "" },
  a4_notForced: { file: AUTH, from: "    void this.maybeRenew(true);\n    return this.renewalAnswered;", to: "    void this.maybeRenew(false);\n    return this.renewalAnswered;" },
  a4_neverAnswered: { file: AUTH, from: "      answered = true;\n      this.holdForTheHour(attempt);", to: "      this.holdForTheHour(attempt);" },
  a4_alwaysAnswered: { file: AUTH, from: "tell(answered);", to: "tell(true);" },
  a4_401Unanswered: { file: AUTH, from: "        answered = true;\n        await this.sessionRejected(token);", to: "        await this.sessionRejected(token);" },
  // S5b
  b_yesByItself: { file: REGISTER, from: "if (existing !== null) setAsked(existing);", to: "if (existing !== null) void onSubmit(form, existing);" },
  b_goBackConfirms: { file: REGISTER, from: "onKeep={() => setAsked(null)}", to: "onKeep={() => { setAsked(null); setConfirmed(asked); }}" },
  b_yesForgotten: { file: REGISTER, from: "          setConfirmed(asked);\n", to: "" },
  b_neverSent: { file: REGISTER, from: "void send(asked);", to: "void send(undefined);" },
  b_anyStatus: { file: CLIENT, from: 'response.status === HTTP_CONFLICT && code === "conflict"', to: "code !== null" },
  b_anyCode: { file: CLIENT, from: 'response.status === HTTP_CONFLICT && code === "conflict"', to: "response.status === HTTP_CONFLICT" },
  b_everyRequest: { file: CLIENT, from: "spec.exposeExistingAccount === true && ", to: "" },
  b_malformedShown: { file: CLIENT, from: "if (existing.success) throw new ExistingAccountError(existing.data);", to: "throw new ExistingAccountError(response.headers.get(EXISTING_ACCOUNT_HEADER) as never);" },
  b_ownerDrops: { file: OWNER, from: "api.register(request, closeAccount)", to: "api.register(request)" },
  b_appDrops: { file: APP, from: "auth.register(form, closeAccount)}", to: "auth.register(form)}" },
  b_controllerDrops: { file: AUTH, from: "this.registerApi(request, closeAccount)", to: "this.registerApi(request)" },
  b_errorBesideQuestion: { file: AUTH, from: "if (failure instanceof ExistingAccountError) return failure.existingAccount;", to: 'if (failure instanceof ExistingAccountError) { this.update({ error: "x" }); return failure.existingAccount; }' },
  b_wordsSwapped: { file: WORDS, from: 'if (code === "conflict") return HANDLE_TAKEN_TEXT;', to: 'if (code === "conflict") return TOO_MANY_TEXT;' },
  b_noContact: { file: WORDS, from: "contact === null ? BARRED_PHONE_TEXT :", to: "true ? BARRED_PHONE_TEXT :" },
  b_tooManySilent: { file: WORDS, from: '  if (code === "rate_limited") return TOO_MANY_TEXT;\n', to: "" },
  b_ordinaryWords: { file: AUTH, from: "(refused ?? messageFor(failure))", to: "messageFor(failure)" },
  b_twoAtOnce: { file: AUTH, from: 'if (this.view.state.kind !== "signedOut" || this.view.busy) return null;', to: 'if (this.view.state.kind !== "signedOut") return null;' },
  b_overSession: { file: AUTH, from: 'if (this.view.state.kind !== "signedOut" || this.view.busy) return null;', to: "if (this.view.busy) return null;" },
};
