// Review only: faults of this review. s_ = T-048 S5c, h_ = T-051 H11b, o_ = the faults named in the old points.
const APP = "App.tsx";
const SIGNED = "SignedInApp.tsx";
const REGISTER = "screens/RegisterScreen.tsx";
const QUESTION = "screens/SignOutQuestion.tsx";
const CONFIRM = "screens/ConfirmScreen.tsx";
const COVER = "screens/UpdateCover.tsx";
const BACK = "ui/useBackButton.ts";
const LAYER = "ui/PracticeLayer.tsx";
const SAFETY = "ui/SafetyNotices.tsx";
const AUTH = "session/authController.ts";
const NOTICE = "session/updateNotice.ts";
const LOADER = "hooks/loaderStore.ts";
const USE = "hooks/useLoader.ts";
const callCheck = { file: APP, from: "if (shown === undefined || !overlayShown(shown)) leaving.ask(", to: "leaving.ask(" };
const callAtMount = { file: QUESTION, from: "    if (up) stay.current();\n", to: "" };
module.exports = {
  ...require("./named.js"),
  s_noCallCheckAtTap: callCheck,
  s_noCallCheckAtMount: callAtMount,
  s_noCallCheckAtAll: [callCheck, callAtMount],
  s_noRuntimeNoQuestion: { file: APP, from: "if (shown === undefined || !overlayShown(shown))", to: "if (shown !== undefined && !overlayShown(shown))" },
  s_questionNoKey: { file: SIGNED, from: '<View key="question" style', to: "<View style" },
  s_noticesInReach: { file: SIGNED, from: "outbox={outbox} covered={covered}", to: "outbox={outbox}" },
  s_noticesOnlyUnderQuestion: { file: SIGNED, from: "outbox={outbox} covered={covered}", to: "outbox={outbox} covered={cover !== null}" },
  s_layerOnlyUnderNotice: { file: SIGNED, from: "silenced={covered}", to: "silenced={updating}" },
  s_layerOnlyUnderQuestion: { file: SIGNED, from: "silenced={covered}", to: "silenced={cover !== null}" },
  s_layerTakesTaps: { file: LAYER, from: 'pointerEvents={silenced ? "none" : "box-none"}', to: 'pointerEvents="box-none"' },
  s_noticesTakeTaps: { file: SAFETY, from: 'pointerEvents={covered ? "none" : "auto"}', to: 'pointerEvents="auto"' },
  s_noticesNeverTaps: { file: SAFETY, from: 'pointerEvents={covered ? "none" : "auto"}', to: 'pointerEvents="none"' },
  s_noticesIos: { file: SAFETY, from: "accessibilityElementsHidden={covered}", to: "accessibilityElementsHidden={false}" },
  s_noticesAndroid: { file: SAFETY, from: 'importantForAccessibility={covered ? "no-hide-descendants" : "auto"}', to: 'importantForAccessibility="auto"' },
  s_noticesAndroidWeak: { file: SAFETY, from: 'covered ? "no-hide-descendants" : "auto"', to: 'covered ? "no" : "auto"' },
  s_backLeavesToo: { file: BACK, from: "return true;", to: "return false;" },
  s_backStays: { file: BACK, from: "return () => back.remove();", to: "return undefined;" },
  s_backFirstClosure: { file: BACK, from: "  latest.current = onBack;\n", to: "" },
  s_backGoes: { file: CONFIRM, from: "useBackButton(onKeep)", to: "useBackButton(onGo)" },
  s_backNotAtQuestions: { file: CONFIRM, from: "  useBackButton(onKeep);\n", to: "" },
  s_backNotAtCover: { file: COVER, from: "  useBackButton(onNotNow);\n", to: "" },
  s_yesTakesFormOfNow: { file: REGISTER, from: "void send(question, question.account);", to: "void send({ form, invitation: question.invitation }, question.account);" },
  s_yesWithoutCode: { file: REGISTER, from: "void send(question, question.account);", to: "void send({ form: question.form, invitation: undefined }, question.account);" },
  s_noOpenCheck: { file: REGISTER, from: "    if (open.current !== question) return;\n", to: "" },
  s_openNotCleared: { file: REGISTER, from: "    open.current = null;\n", to: "" },
  s_yesNotKept: { file: REGISTER, from: "    setConfirmed(question.account);\n", to: "" },
  s_noKeptAsYes: { file: REGISTER, from: "    if (!yes) return;\n    setConfirmed(question.account);\n", to: "    setConfirmed(question.account);\n    if (!yes) return;\n" },
  s_handleOpen: { file: REGISTER, from: "maxLength={20} editable={!busy} />", to: "maxLength={20} />" },
  s_adultOpen: { file: REGISTER, from: "value={form.declaredAdult}\n          disabled={busy}", to: "value={form.declaredAdult}" },
  s_termsOpen: { file: REGISTER, from: "value={form.acceptedTerms}\n          disabled={busy}", to: "value={form.acceptedTerms}" },
  s_codeOpen: { file: REGISTER, from: "capitals\n          editable={!busy}", to: "capitals" },
  h_refusalStays: { file: REGISTER, from: "            setAsSent(false);\n", to: "" },
  h_refusalNever: { file: REGISTER, from: "    setAsSent(true);\n", to: "" },
  h_otherErrorsHidden: { file: REGISTER, from: "error === CODE_REFUSED_TEXT && !asSent ? null : error", to: "!asSent ? null : error" },
  h_unreadableStays: { file: REGISTER, from: "            setUnreadable(false);\n", to: "" },
  h_noTrim: { file: REGISTER, from: 'code.trim() !== ""', to: 'code !== ""' },
  h_emptyIsUnreadable: { file: REGISTER, from: 'invited && code.trim() !== "" ?', to: "invited ?" },
  h_errorNotLive: { file: REGISTER, from: '<Notice text={shownError} tone="error" live />', to: '<Notice text={shownError} tone="error" />' },
  h_errorNotSaid: { file: REGISTER, from: "  useSpoken(shownError);\n", to: "" },
  h_onlyCodeSaid: { file: REGISTER, from: "  useSpoken(shownError);\n", to: "  useSpoken(shownError === CODE_UNREADABLE_TEXT || shownError === CODE_REFUSED_TEXT ? shownError : null);\n" },
  h_emptyIsRefused: { file: AUTH, from: "error: invitation === undefined ? null : CODE_REFUSED_TEXT", to: "error: this.view.invited ? CODE_REFUSED_TEXT : null" },
  h_reloadAll: { file: LOADER, from: 'if (this.snapshot.errorCode === "client_too_old") this.reload();', to: "this.reload();" },
  h_reloadAnyError: { file: LOADER, from: 'if (this.snapshot.errorCode === "client_too_old") this.reload();', to: "if (this.snapshot.errorCode !== null) this.reload();" },
  h_reloadNever: { file: LOADER, from: 'if (this.snapshot.errorCode === "client_too_old") this.reload();', to: "" },
  h_keepsListening: { file: USE, from: "      stop();\n", to: "" },
  h_notDisposed: { file: USE, from: "      store.dispose();\n", to: "" },
  h_toldAtEachChange: { file: NOTICE, from: 'if (state === "none") for', to: "for" },
  h_toldWhenLifted: { file: NOTICE, from: 'if (state === "none") for', to: 'if (state !== "shown") for' },
  h_goneNotRemoved: { file: NOTICE, from: "return () => void whenGone.delete(listener);", to: "return () => undefined;" },
  h_panelTalksUnderCover: { file: LAYER, from: "covered={() => silencedNow.current || ", to: "covered={() => " },
  h_panelOldClosure: { file: LAYER, from: "covered={() => silencedNow.current || ", to: "covered={() => silenced || " },
  h_silencedNowFrozen: { file: LAYER, from: "  silencedNow.current = silenced;\n", to: "" },
};
