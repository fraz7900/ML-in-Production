// One fault each: [file under src, text there, text instead]. GREEN means that no test of the slice sees it.
export const tests = {
  p8b: "/(t041-s7-p8b|t041-s7-p7b|signedIn[A-Za-z]*)\\.test\\.ts$",
  p11: "/(t041-s7-p11|callUi|callLayer[A-Za-z]*)\\.test\\.ts$",
  p10b: "/(t041-s7-p10b|t041-s7-p7b)\\.test\\.ts$",
};
const A = "SignedInApp.tsx", L = "ui/PracticeLayer.tsx", R = "ui/PracticeReport.tsx", U = "ui/Underneath.tsx", C = "calls/CallController.ts";
/** The faults the slice's own tests do not see, against every test of the neighbourhood. */
tests.wide = "/(t041-|t033-|signedIn|callLayer|practice|surface|requestsChat)[A-Za-z0-9-]*\\.test\\.ts$";
export const sets = {
  wide: {
    chatReachable: [[A, "panel={reported !== null}>\n          <ChatScreen", "panel={false}>\n          <ChatScreen"]],
    underSpeaks: [[U, "overlayShown(calls.snapshot())) || panel ||", "overlayShown(calls.snapshot())) ||"]],
    nameDropped: [[R, "            name={name}\n", ""]],
    speaksUnderCall: [[R, "<CoveredContext.Provider value={covered}>", "<CoveredContext.Provider value={() => false}>"]],
    closeScrolls: [[R, "        </ScrollView>\n        <View style={styles.buttons}>\n          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </View>", "          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </ScrollView>"]],
    titleGone: [[R, "{name ?? SOMEONE}", "{SOMEONE}"]],
  },
  p8b: {
    discoveryDoor: [[A, "outbox={outbox} practice={practice} {...", "outbox={outbox} {..."]],
    settingsOwn: [[A, "practiceOwn={practice?.own ?? null}", "practiceOwn={null}"]],
    underneathPractice: [[A, "<Underneath calls={calls} practice={practice} panel={reported !== null}>\n        {tab", "<Underneath calls={calls} panel={reported !== null}>\n        {tab"]],
  },
  p11: {
    warningNotStopped: [[C, "      stopWarning();\n", ""]],
    warningNotTold: [[C, "          changed();\n", ""]],
    warningEarly: [[C, "}, lengthMs - TWO_MINUTES_MS)", "}, lengthMs - TWO_MINUTES_MS - 5000)"]],
    shortCallWarns: [[C, "lengthMs > TWO_MINUTES_MS", "lengthMs >= TWO_MINUTES_MS"]],
    overOnAnyEnd: [[C, `reason === "ended" && now() - seenAtMs`, "now() - seenAtMs"]],
    endedNotAsked: [[C, "    slot.practice?.ended(reason);\n", ""]],
    notSpoken: [["ui/CallLayer.tsx", "  useSpoken(model?.time ?? null);", "  useSpoken(null);"]],
    notLive: [["ui/CallOverlay.tsx", "<Notice text={model.time} live />", "<Notice text={model.time} />"]],
    timeWhileJoining: [["viewmodel/callUi.ts", `if (phase !== "active") return null;`, `if (phase === "ended") return null;`]],
    boxDropped: [["ui/CallOverlay.tsx", "          {safety}\n          {notices}\n        </ScrollView>", "          {safety}\n        </ScrollView>"]],
  },
  p10b: {
    tabsReachable: [[A, "panel={reported !== null}>\n        {tab", "panel={false}>\n        {tab"]],
    chatReachable: [[A, "panel={reported !== null}>\n          <ChatScreen", "panel={false}>\n          <ChatScreen"]],
    underSpeaks: [[U, "overlayShown(calls.snapshot())) || panel ||", "overlayShown(calls.snapshot())) ||"]],
    sessionNotAsked: [[A, "panelFor !== null && panelFor.of === practice", "panelFor !== null"]],
    blockLeavesOpen: [[R, "onBlocked={close}", "onBlocked={() => undefined}"]],
    nameDropped: [[R, "            name={name}\n", ""]],
    outboxDropped: [[R, "            outbox={outbox}\n", ""]],
    blockPeerDropped: [[R, "            blockPeer={blockPeer}\n", ""]],
    contextWrong: [[R, `context: "profile"`, `context: "chat"`]],
    speaksUnderCall: [[R, "<CoveredContext.Provider value={covered}>", "<CoveredContext.Provider value={() => false}>"]],
    closeScrolls: [[R, "        </ScrollView>\n        <View style={styles.buttons}>\n          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </View>", "          <Button label={CLOSE} kind=\"secondary\" onPress={close} />\n        </ScrollView>"]],
    backCancels: [[L, `if (top === "report") reporting!.set(null);\n      else if`, "if"]],
    connectingUnderPanel: [[L, `connecting ? "connecting" : panel ? "report"`, `panel ? "report" : connecting ? "connecting"`]],
    waitSpeaks: [[L, "covered={underCall || connecting || panel}", "covered={underCall || connecting}"]],
    notFull: [[L, "model !== null || connecting || panel ?", "model !== null || connecting ?"]],
    titleGone: [[R, "{name ?? SOMEONE}", "{SOMEONE}"]],
    keyShared: [[L, "key={`report:${reported.requestId}`}", `key="card"`]],
  },
};
