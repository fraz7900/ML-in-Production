// Review only: the faults that F-T-048-374, 382, 398 and F-T-051-42, 54 name, on today's lines.
const old48 = require("./old48/faults48.js");
const saved = {
  o42_cardNotSilenced: { file: "SignedInApp.tsx", from: " silenced={covered}", to: "" },
  o42_askedOnly: { file: "screens/UpdateCover.tsx", from: "return call || asked || answering;", to: "return call || asked;" },
  o42_noSubscribeCall: { file: "screens/UpdateCover.tsx", from: "calls?.subscribe(listener) ?? noop, [calls]", to: "noop, [calls]" },
  o42_noSubscribeAsked: { file: "screens/UpdateCover.tsx", from: "useSyncExternalStore(practice?.subscribe ?? never,", to: "useSyncExternalStore(never," },
  o42_notLive: { file: "screens/UpdateCover.tsx", from: "text={shown ? UPDATE_TEXT : null} live", to: "text={shown ? UPDATE_TEXT : null}" },
  o42_textAtOnce: { file: "screens/UpdateCover.tsx", from: "text={shown ? UPDATE_TEXT : null} live", to: "text={UPDATE_TEXT} live" },
  o42_lineInChatMissing: { file: "SignedInApp.tsx", from: "          {banner}\n          {updateLine}\n        </Underneath>\n        {practiceLayer}", to: "          {banner}\n        </Underneath>\n        {practiceLayer}" },
  o42_registerNotLive: { file: "screens/RegisterScreen.tsx", from: "<Notice text={tooOld ? UPDATE_TEXT : null} live />", to: "<Notice text={tooOld ? UPDATE_TEXT : null} />" },
  o54_storedInView: { file: "session/authController.ts", from: "this.update({ invited: true, error:", to: "this.update({ invited: true, notice: invitation ?? null, error:" },
  o54_fieldAlways: { file: "screens/RegisterScreen.tsx", from: "      {invited ? (\n", to: "      {invited || error !== null ? (\n" },
  o54_textNotLive: { file: "screens/RegisterScreen.tsx", from: "<Notice text={invited ? INVITATION_TEXT : null} live />", to: "<Notice text={invited ? INVITATION_TEXT : null} />" },
};
module.exports = {
  ...saved,
  o374_onlyOpenCheck: old48.a2_onlyOpenCheck,
  o374_otherAccount: old48.a2_otherAccount,
  o374_reachableUnderSetup: old48.a2_reachableUnderSetup,
  o382_upForgotten: old48.a3_upForgotten,
  o382_callEndsIt: old48.a3_callEndsIt,
  o398_anyStatus: old48.b_anyStatus,
  o398_anyCode: old48.b_anyCode,
};
