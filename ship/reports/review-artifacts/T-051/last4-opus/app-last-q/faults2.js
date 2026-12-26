// Review only: the breaks that earlier reviews saw go unnoticed, written for the head 258e6b2f.
const PANEL = "ui/ReportPanel.tsx";
const AUTH = "session/authController.ts";
const SOCK = "events/eventSocket.ts";
const CHAT = "screens/ChatScreen.tsx";
const REQ = "screens/RequestsScreen.tsx";
const PROF = "screens/ProfileScreen.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const KIT = "ui/kit.tsx";
const APP = "SignedInApp.tsx";
const START = (name) => `{...(${name}.touchStart === undefined ? {} : { onTouchStart: ${name}.touchStart })}`;
module.exports = {
  // 629
  k6: { file: PANEL, from: "useRef(isOpen ? now() : Number.NEGATIVE_INFINITY)", to: "useRef(Number.NEGATIVE_INFINITY)" },
  k7: { file: PANEL, from: "<BlockBack onKeep={() => setConfirmingBlock(false)} />", to: "" },
  k13: { file: PANEL, from: "onPressIn={confirmGuard.pressIn}", to: "" },
  k14: { file: PANEL, from: "onPressIn={formGuard.pressIn}", to: "" },
  k17: { file: SOCK, from: "timerDueAt = elapsed() + delayMs;", to: "timerDueAt = Date.now() + delayMs;" },
  k9: { file: PANEL, from: "category === null || alreadySent || outbox", to: "category === null || outbox" },
  // 642
  s2: { file: AUTH, from: "|| since(floor.dateMs, this.now().getTime())", to: "" },
  s3: { file: AUTH, from: "|| since(floor.elapsedMs, this.monotonicNow())", to: "" },
  s6: { file: SOCK, from: "if (wasAccepted) lastAttemptAt = elapsed();", to: "lastAttemptAt = elapsed();" },
  // 566
  i8: { file: "App.tsx", from: "auth.connectionRefused(sessionToken, accepted)", to: "auth.connectionRefused(sessionToken)" },
  i11: { file: APP, from: "            accepted = true;\n            joined.opened();", to: "            accepted = true;\n            refusals = 0;\n            joined.opened();" },
  i12: { file: SOCK, from: "    if (stopped) return;\n    backoff = INITIAL_BACKOFF_MS;\n", to: "    if (stopped) return;\n" },
  i13: { file: AUTH, from: "    this.lastAsked = null;\n", to: "" },
  // 580
  j5: { file: CHAT, from: "          focusTitle\n", to: "" },
  j7: { file: CHAT, from: "{gone && reportingMessage ? null : (", to: "{false ? null : (" },
  j9: { file: PANEL, from: "openNow.current = isOpen;", to: "openNow.current = open;" },
  // F-T-052-391
  e10: { file: "ui/SafetyNotices.tsx", from: "onPress={() => outbox.dismiss(newest.accountId)}", to: "onPress={() => undefined}" },
  e11: { file: "ui/SafetyNotices.tsx", from: "onPress={() => void outbox.retry(newest.accountId, blockPeer)}", to: "onPress={() => undefined}" },
  // F-T-052-457
  m2: { file: REQ, from: "          recordChange(event.request);\n", to: "" },
  m5: { file: CHAT, from: "(closed.current ? [] : mergeMessages(loaded, current ?? []))", to: "mergeMessages(loaded, current ?? [])" },
  m6: { file: CHAT, from: "if (text === null || closed.current) return;", to: "if (text === null) return;" },
  m8: { file: CHAT, from: "if (!closed.current && event.type", to: "if (event.type" },
  m14: { file: "screens/ConfirmScreen.tsx", from: START("guard"), to: "" },
  m15: { file: "screens/DeleteScreen.tsx", from: START("guard"), to: "" },
  m16: { file: "screens/SuspendedScreen.tsx", from: START("guard"), to: "" },
  m17: { file: "ui/PracticeCard.tsx", from: "onTouchStart: guarded.touchStart,", to: "" },
  m18: { file: KIT, from: "{...(onTouchStart === undefined ? {} : { onTouchStart })}", to: "" },
  m19: { file: "viewmodel/practiceCard.ts", from: "active?.place ?? ended?.place ?? touched?.place ?? null", to: "touched?.place ?? null" },
  m21: { file: "App.tsx", from: "export default function App() {", to: 'export default function App() {\n  throw new Error("planted: the outermost piece breaks");' },
  m22: { file: "App.tsx", from: "<AppRoot origins={origins} store={deviceSessionStore} environment={environment} />", to: "<View />" },
  // F-T-054-75
  l33: { file: PROF, from: "<Text style={look.body}>{active.label}</Text>", to: "<Text style={look.body}>{choice?.label}</Text>" },
  l35: { file: "screens/DiscoveryScreen.tsx", from: "style={styles.card}", to: "style={{ minHeight: 48 }}" },
  l40: { file: PROF, from: "?? choices[0] ?? null;", to: "?? null;" },
  l41: { file: APP, from: "maxFontSizeMultiplier={1.3}", to: "maxFontSizeMultiplier={3}" },
  l3f: { file: KIT, from: "borderWidth: 2, paddingVertical: space.small - 1, paddingHorizontal: space.medium - 1 }", to: "borderWidth: 2 }" },
  l37: { file: PROF, from: "<Text style={look.strong}>{DISCOVERY_LABELS.chooseIntro}</Text>", to: "" },
  // F-T-055-116 to 118
  leaveStays: { file: APP, from: "if (next !== null) setTab(next);", to: "" },
  catDeadLeft: { file: PANEL, from: "onPress={() => setCategory(item.value)}", to: "onPress={() => (openOnly ? undefined : setCategory(item.value))}" },
  bioDeadInSetup: { file: SETUP, from: "onChangeText={(text) => {", to: "onChangeText={(text) => {\n              if (initial === undefined) return;" },
  expandedWrong: { file: KIT, from: "{ expanded }", to: "{ expanded: !expanded }" },
  expandedGone: { file: KIT, from: "...(expanded === undefined ? {} : { expanded })", to: "" },
  tabUnsaid: { file: APP, from: "accessibilityState={{ selected }}", to: "accessibilityState={{ selected: false }}" },
};
