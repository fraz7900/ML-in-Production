const APP = "App.tsx";
const AUTH = "session/authController.ts";
const CLIENT = "api/client.ts";
const OWNER = "session/appOwner.ts";
const SIGNED = "SignedInApp.tsx";
const REGISTER = "screens/RegisterScreen.tsx";
const COVER = "screens/UpdateCover.tsx";
const NOTICE = "session/updateNotice.ts";
const LAYER = "ui/PracticeLayer.tsx";
const ERRORS = "api/errors.ts";
const TEXT = "viewmodel/errorText.ts";
const KIT = "ui/kit.tsx";
module.exports = {
  // H12b: the client
  u_versionOnlySignedIn: { file: CLIENT, from: 'Accept: "application/json", [CLIENT_VERSION_HEADER]: APP_VERSION };', to: 'Accept: "application/json", ...(spec.authenticated === false ? {} : { [CLIENT_VERSION_HEADER]: APP_VERSION }) };' },
  u_versionNotPinned: { file: CLIENT, from: ', CLIENT_VERSION_HEADER.toLowerCase()]);', to: ']);' },
  u_anyStatus: { file: CLIENT, from: "const forbidden = response.status === HTTP_FORBIDDEN;", to: "const forbidden = response.status >= 400;" },
  u_onlySignedIn: { file: CLIENT, from: 'if (forbidden && isOurWord(refusal, "client_too_old")) {', to: 'if (forbidden && token !== null && isOurWord(refusal, "client_too_old")) {' },
  u_notTold: { file: CLIENT, from: "      this.options.onTooOld?.();\n", to: "" },
  u_suspendedUnsigned: { file: CLIENT, from: 'if (forbidden && spec.authenticated !== false && token !== null && isOurWord(refusal, "suspended")) {', to: 'if (forbidden && isOurWord(refusal, "suspended")) {' },
  u_bodyWithoutLimit: { file: CLIENT, from: "forbidden ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS) : undefined", to: "forbidden ? await readJson(response) : undefined" },
  u_looseBody: { file: ERRORS, from: "export const ErrorBody = z.strictObject(", to: "export const ErrorBody = z.object(" },
  // H12b: the notice
  u_eachRefusal: { file: NOTICE, from: 'if (this.state === "none") this.set("shown");', to: 'this.set("shown");' },
  u_frontAlways: { file: NOTICE, from: '    if (this.state === "none") return;\n', to: "" },
  u_frontStaysLifted: { file: NOTICE, from: '    this.set("shown");\n    const heard', to: "    const heard" },
  u_failureClears: { file: NOTICE, from: "      () => undefined,\n    );", to: '      () => this.set("none"),\n    );' },
  u_oldAnswerClears: { file: NOTICE, from: "if (this.refusals === heard) ", to: "" },
  u_notWired: { file: OWNER, from: "    onTooOld: () => update.refused(),\n", to: "" },
  u_noFront: { file: APP, from: "        update.front();\n", to: "" },
  u_overQuestion: { file: SIGNED, from: 'const due = update === "shown" && cover === null;', to: 'const due = update === "shown";' },
  u_overCall: { file: SIGNED, from: "const updating = due && !busy;", to: "const updating = due;" },
  u_alsoLifted: { file: SIGNED, from: 'const due = update === "shown" &&', to: 'const due = update !== "none" &&' },
  u_lineAlways: { file: SIGNED, from: 'update === "lifted" ? (', to: 'update !== "none" ? (' },
  u_reachableUnder: { file: SIGNED, from: "const covered = over !== null;", to: "const covered = cover !== null;" },
  u_cardNotSilenced: { file: SIGNED, from: " silenced={updating}", to: "" },
  u_callOnly: { file: COVER, from: "return call || asked || answering;", to: "return call;" },
  u_askedOnly: { file: COVER, from: "return call || asked || answering;", to: "return call || asked;" },
  u_noSubscribeCall: { file: COVER, from: "calls?.subscribe(listener) ?? noop, [calls]", to: "noop, [calls]" },
  u_noSubscribeAsked: { file: COVER, from: "useSyncExternalStore(practice?.subscribe ?? never,", to: "useSyncExternalStore(never," },
  u_notLive: { file: COVER, from: "text={shown ? UPDATE_TEXT : null} live", to: "text={shown ? UPDATE_TEXT : null}" },
  u_textAtOnce: { file: COVER, from: "text={shown ? UPDATE_TEXT : null} live", to: "text={UPDATE_TEXT} live" },
  u_lineInChatMissing: { file: SIGNED, from: "          {banner}\n          {updateLine}\n        </Underneath>\n        {practiceLayer}", to: "          {banner}\n        </Underneath>\n        {practiceLayer}" },
  u_lineInWaitMissing: { file: SIGNED, from: '<WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />\n          {banner}\n          {notices}\n          {updateLine}', to: '<WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />\n          {banner}\n          {notices}' },
  u_registerNotLive: { file: REGISTER, from: '<Notice text={tooOld ? UPDATE_TEXT : null} live />', to: "<Notice text={tooOld ? UPDATE_TEXT : null} />" },
  u_genericText: { file: TEXT, from: '    case "client_too_old":\n      return UPDATE_LINE;\n', to: '    case "client_too_old":\n      return GENERIC_TEXT;\n' },
  // H11
  i_storedInView: { file: AUTH, from: "this.update({ invited: true, error:", to: "this.update({ invited: true, notice: invitation ?? null, error:" },
  i_guess: { file: AUTH, from: "error: invitation === undefined ? null : CODE_REFUSED_TEXT", to: "error: CODE_REFUSED_TEXT" },
  i_invitedStays: { file: AUTH, from: "invited: false, notice: STORAGE_SAVING_TEXT", to: "notice: STORAGE_SAVING_TEXT" },
  i_anyRefusal: { file: AUTH, from: 'failure.code === "invitation_required"', to: "failure.status === 403" },
  i_notWithClose: { file: CLIENT, from: "...(invitation === undefined ? {} :", to: "...(invitation === undefined || closeAccount !== undefined ? {} :" },
  i_closeLost: { file: CLIENT, from: "...(closeAccount === undefined ? {} :", to: "...(closeAccount === undefined || invitation !== undefined ? {} :" },
  i_raw: { file: REGISTER, from: "const invitation = invited ? readInvitationCode(code) : undefined;", to: "const invitation = invited ? code : undefined;" },
  i_sendsUnreadable: { file: REGISTER, from: "if (invitation === null) return setUnreadable(true);", to: "if (invitation === null) setUnreadable(true);" },
  i_unreadableStays: { file: REGISTER, from: "            setUnreadable(false);\n", to: "" },
  i_forgottenAfterRefusal: { file: REGISTER, from: "    if (existing !== null) setAsked(existing);", to: "    setCode(\"\");\n    if (existing !== null) setAsked(existing);" },
  i_fieldAlways: { file: REGISTER, from: "      {invited ? (\n", to: "      {invited || error !== null ? (\n" },
  i_textNotLive: { file: REGISTER, from: "<Notice text={invited ? INVITATION_TEXT : null} live />", to: "<Notice text={invited ? INVITATION_TEXT : null} />" },
  i_noCapitals: { file: KIT, from: 'capitals ? "characters" : "none"', to: '"none"' },
  i_notSaid: { file: REGISTER, from: "  useSpoken(invited ? INVITATION_TEXT : null);\n", to: "" },
  i_ownerDropsIt: { file: OWNER, from: "api.register(request, closeAccount, invitation)", to: "api.register(request, closeAccount)" },
  i_appDropsIt: { file: APP, from: "auth.register(form, closeAccount, invitation)", to: "auth.register(form, closeAccount)" },
};
