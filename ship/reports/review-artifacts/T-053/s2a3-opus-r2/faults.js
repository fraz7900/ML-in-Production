const CLIENT = "api/client.ts";
const AUTH = "session/authController.ts";
const SCREEN = "screens/SuspendedScreen.tsx";
const TEXTS = "viewmodel/suspendedTexts.ts";
const KIT = "ui/kit.tsx";
const COUNT = "(answer === TIMEOUT ? asked !== this.asked : asked < this.countsFrom)";
const GUARD = "if (at - leftAt.current >= CALL_TAP_GUARD_MS || at < leftAt.current) onSignOut();";
const WARN = '<Notice text={leaving ? SIGN_OUT_WARNING : null} tone="error" live />';
module.exports = {
  // 138: the five named faults
  appStaysTillAnswer: { file: "App.tsx", from: "if (view.barred !== null) {", to: "if (view.barred !== null && view.barred.status !== null) {" },
  goneSession: { file: AUTH, from: `if (this.token() !== token || ${COUNT}) return;`, to: `if (${COUNT}) return;` },
  otherToken: { file: AUTH, from: "if (this.token() !== token || this.view.barred !== null) return;", to: "if (this.view.barred !== null) return;" },
  noLimit403: { file: CLIENT, from: "const refusal = forbidden ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS)", to: "const refusal = forbidden ? await readJson(response)" },
  questionNoDeadline: { file: AUTH, from: "answer = await withDeadline(this.schedule, RENEW_TIMEOUT_MS, (signal) => read(token, signal));", to: "answer = await read(token, new AbortController().signal);" },
  // 137: the numbers
  olderFailureSpeaks: { file: AUTH, from: COUNT, to: "(answer !== TIMEOUT && asked < this.countsFrom)" },
  failureOutdates: { file: AUTH, from: "if (answer !== TIMEOUT) this.countsFrom = asked;", to: "this.countsFrom = asked;" },
  newestOnly: { file: AUTH, from: COUNT, to: "asked !== this.asked" },
  orderForgotten: { file: AUTH, from: "    if (answer !== TIMEOUT) this.countsFrom = asked;\n", to: "" },
  refusalOneLess: { file: AUTH, from: "this.countsFrom = this.asked + 1;", to: "this.countsFrom = this.asked;" },
  equalDropped: { file: AUTH, from: "asked < this.countsFrom)", to: "asked <= this.countsFrom)" },
  // 152: the half second
  guardFirstTimeOnly: { file: SCREEN, from: "    leftAt.current = now();\n", to: "    if (leftAt.current === 0) leftAt.current = now();\n" },
  guardFiveSeconds: { file: SCREEN, from: "at - leftAt.current >= CALL_TAP_GUARD_MS", to: "at - leftAt.current >= 5_000" },
  guardNone: { file: SCREEN, from: GUARD, to: "void at; onSignOut();" },
  clockBackDead: { file: SCREEN, from: " || at < leftAt.current", to: "" },
  cancelGuarded: { file: SCREEN, from: "onPress={() => setLeaving(false)}", to: "onPress={() => { if (now() - leftAt.current >= CALL_TAP_GUARD_MS) setLeaving(false); }}" },
  // 151: the warning
  warningNotLive: { file: SCREEN, from: WARN, to: '<Notice text={leaving ? SIGN_OUT_WARNING : null} tone="error" />' },
  warningOnlyThen: { file: SCREEN, from: WARN, to: '{leaving ? <Notice text={SIGN_OUT_WARNING} tone="error" live /> : null}' },
  warningUnsaidIos: { file: SCREEN, from: "  useSpoken(leaving ? SIGN_OUT_WARNING : null);\n", to: "" },
  sameKey: { file: SCREEN, from: 'key="yes"', to: 'key="first"' },
  wordsNoStop: { file: KIT, from: "(text === null ? { accessible: false } : {})", to: "(live ? { accessible: false } : {})" },
  // 153: Check again
  busyAfterFailure: { file: SCREEN, from: "    } finally {\n", to: "    } catch (failure) {\n      throw failure;\n    }\n    {\n" },
  saidAtTheTap: { file: SCREEN, from: "    setBusy(true);\n", to: "    setBusy(true);\n    setChecked({ count: checked.count + 1, before: text });\n" },
  wordsAtTheEnd: { file: SCREEN, from: "useSpoken(checked.before === text ? text : null, checked.count);", to: "useSpoken(checked.count > 0 ? text : null, checked.count);" },
  busyUntold: { file: SCREEN, from: " busy={busy} disabled={busy}", to: " disabled={busy}" },
  noLock: { file: SCREEN, from: "    if (asking.current) return;\n", to: "" },
  appDoesNotWait: { file: "App.tsx", from: "onCheck={() => auth.checkAccount()}", to: "onCheck={async () => void auth.checkAccount()}" },
  checkNotWired: { file: "App.tsx", from: "onCheck={() => auth.checkAccount()}", to: "onCheck={async () => undefined}" },
  signOutNotWired: { file: "App.tsx", from: "onCheck={() => auth.checkAccount()} onSignOut={() => void auth.signOut()}", to: "onCheck={() => auth.checkAccount()} onSignOut={() => undefined}" },
  // the sentence
  ageAsRules: { file: TEXTS, from: 'status.reason === "adults_only" ? BANNED_FOR_AGE : BANNED', to: "BANNED" },
  everyBanAge: { file: TEXTS, from: 'status.reason === "adults_only" ? BANNED_FOR_AGE : BANNED', to: "BANNED_FOR_AGE" },
};
