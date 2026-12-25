const BOX = "viewmodel/safetyOutbox.ts";
const PANEL = "ui/ReportPanel.tsx";
const LAYER = "ui/CallLayer.tsx";
const OVERLAY = "ui/CallOverlay.tsx";
const ARRIVAL = "ui/useCallArrival.ts";
module.exports = {
  // the last reviewer's, which stayed green then
  shownWhenShut: { file: PANEL, from: "if (open && place !== undefined)", to: "if (place !== undefined)" },
  backGivesAll: { file: "ui/PracticeLayer.tsx", from: "giveUpDraft(reporting!.open!.accountId, cardPlace(reporting!.open!.requestId))", to: 'setDraft(reporting!.open!.accountId, "")' },
  placeNotCall: { file: BOX, from: "`call ${call}`", to: "`call ${String(call).length * 0}`" },
  olderNotForgotten: { file: BOX, from: "    this.older.delete(key);\n    this.written.set", to: "    this.written.set" },
  lateAnyPerson: { file: PANEL, from: "openNow.current && shownFor(personOf(request))", to: "openNow.current" },
  lateShut: { file: PANEL, from: 'request.kind === "report" && openNow.current &&', to: 'request.kind === "report" &&' },
  noNote: { file: OVERLAY, from: "          <Notice text={model.note} />\n", to: "" },
  noModal: { file: OVERLAY, from: " accessibilityViewIsModal", to: "" },
  // mine: keyboard and half second
  dismissEveryState: { file: ARRIVAL, from: "if (call === undefined || (call !== null && shown.callId !== call)) Keyboard", to: "Keyboard" },
  dismissAtId: { file: ARRIVAL, from: "(call !== null && shown.callId !== call)", to: "shown.callId !== call" },
  notAtMount: { file: ARRIVAL, from: "    look();\n", to: "" },
  guardFirstOnly: { file: ARRIVAL, from: "      since.current = now();\n", to: "      if (call === undefined) since.current = now();\n" },
  guardNotGiven: { file: LAYER, from: " ready={ready}", to: "" },
  cardKeyboard: { file: "ui/Underneath.tsx", from: "    if (gone) Keyboard.dismiss();\n", to: "" },
  // mine: words
  panelNotSettled: { file: PANEL, from: "      outbox?.settled(since);\n", to: "" },
  retryNotSettled: { file: BOX, from: "    this.settled(since);\n", to: "" },
  arrivedAnyReport: { file: BOX, from: "      if (flying !== key) continue;\n", to: "" },
  flyingStays: { file: BOX, from: "      this.arrived.add(since);\n      this.flying.delete(since);\n", to: "      this.arrived.add(since);\n" },
  retryNoAttempt: { file: BOX, from: "    const since = this.attempt(request);\n    let accepted", to: "    const since = ++this.clock;\n    let accepted" },
  signOutFlying: { file: BOX, from: "this.older, this.flying, this.arrived,", to: "this.older, this.arrived," },
  panelPlaceGen: { file: LAYER, from: "place={callPlace(model.callId ?? model.gen)}", to: "place={callPlace(model.gen)}" },
};
