// One fault each: [file under src, text there, text instead]. GREEN means that no test of the set sees it.
export const tests = {
  p10c: "/(t041-s7-p10b|t041-s7-p10c|t041-s7-p11|t041-s7-p7b|t041-s7-p5[A-Za-z0-9-]*|callOverlay[A-Za-z]*|practiceTrunk)\\.test\\.ts$",
  trunk: "/(practiceTrunk|t041-s7-[A-Za-z0-9-]*|practiceScope|signedIn[A-Za-z]*)\\.test\\.ts$",
};
const A = "SignedInApp.tsx", L = "ui/PracticeLayer.tsx", R = "ui/PracticeReport.tsx", P = "ui/ReportPanel.tsx";
const C = "calls/CallController.ts", M = "practice/answerMachine.ts", O = "ui/CallOverlay.tsx", S = "ui/PracticePart.tsx";
tests.wide = "/(t041-|t033-|signedIn|callLayer|practice|surface|requestsChat|safety|report|block)[A-Za-z0-9-]*\\.test\\.ts$";
tests.six = tests.p10c;
const U = "ui/Underneath.tsx";
export const sets = {
  /** The six of round 1 (F-T-041-2600). */
  six: {
    chatReachable: [[A, "panel={reported !== null}>\n          <ChatScreen", "panel={false}>\n          <ChatScreen"]],
    underSpeaks: [[U, "overlayShown(calls.snapshot())) || panel ||", "overlayShown(calls.snapshot())) ||"]],
    nameDropped: [[R, "            name={name}\n", ""]],
    speaksUnderCall: [[R, "<CoveredContext.Provider value={covered}>", "<CoveredContext.Provider value={() => false}>"]],
    closeScrolls: [[R, "        </ScrollView>\n        <View style={styles.buttons}>\n          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </View>", "          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </ScrollView>"]],
    titleGone: [[R, "{name ?? SOMEONE}", "{SOMEONE}"]],
  },
  wide: {
    askSaysTaken: [["practice/PracticeRuntime.ts", "      if (key === null) return false;\n      feed({ type: \"ask\"", "      if (key === null) return true;\n      feed({ type: \"ask\""]],
    meetingDeaf: [["practice/meeting.ts", "  answer.subscribe(() => {\n    tellAsker();", "  answer.subscribe(() => {"]],
    guardNeedsYes: [[P, "if (blockReady?.() === false) return;", "if (blockReady?.() !== true) return;"]],
  },
  p10c: {
    neverUncovered: [[A, "covered(next !== null)", "covered(true)"]],
    toldNothing: [[A, "            practice?.answer.covered(next !== null); // first told: after Close the card is read before it is drawn\n", ""]],
    coveredStopsReads: [[M, "      return inSight(state) === id && state.asking[id] === undefined ? readCard", "      return onScreen(state, id) && state.asking[id] === undefined ? readCard"]],
    alwaysOutdated: [[M, "before.known[id] !== undefined && left(state, id, now) <= 0;", "before.known[id] !== undefined;"]],
    guardShared: [[R, "blockReady.current = true), CARD_GUARD_MS)", "blockReady.current = true), CARD_GUARD_MS * 4)"]],
    guardOnReport: [[P, `<Button label="Report" kind="secondary" onPress={() => setOpen(!open)} />`, `<Button label="Report" kind="secondary" onPress={() => (blockReady?.() === false ? undefined : setOpen(!open))} />`]],
    guardNeedsYes: [[P, "if (blockReady?.() === false) return;", "if (blockReady?.() !== true) return;"]],
    hangUpIsTime: [[C, `reason === "connection_error";`, `reason === "connection_error" || reason === "hangup";`]],
    nearlyWider: [[C, "export const NEARLY_OVER_MS = 60_000;", "export const NEARLY_OVER_MS = 600_000;"]],
    lateAtLimit: [[C, "<= LATE_WARNING_MS) return;", "< LATE_WARNING_MS) return;"]],
    allEdges: [[O, `edges={["bottom"]} `, ""]],
  },
  trunk: {
    backCancelsLateYes: [[L, `      else if (top === "ending") practice.dismiss(); // "Close", never "Cancel it"\n`, ""]],
    backUnderPanel: [[L, `if (top === "report") reporting!.set(null);\n      else if`, "if"]],
    panelAfterWait: [[L, `panel ? "report" : wait`, `wait !== "none" ? wait : panel ? "report" : wait`]],
    failedTapSilent: [["viewmodel/practiceAsk.ts", `door.ask(choice) ? "sent" : "failed"`, `(door.ask(choice), "sent")`]],
    askSaysTaken: [["practice/PracticeRuntime.ts", "      if (key === null) return false;\n      feed({ type: \"ask\"", "      if (key === null) return true;\n      feed({ type: \"ask\""]],
    askedAgainCut: [["practice/practiceScope.ts", "      askedTheirs: (request) => answer.askedAgain(request),\n", ""]],
    meetingDeaf: [["practice/meeting.ts", "  answer.subscribe(() => {\n    tellAsker();", "  answer.subscribe(() => {"]],
    settingsOwn: [[A,"practiceOwn={practice?.own ?? null}", "practiceOwn={null}"]],
  },
};
export { S };
