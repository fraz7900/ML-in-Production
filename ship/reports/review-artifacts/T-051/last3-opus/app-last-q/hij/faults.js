// Review only: changes put into the source in memory. `from` must be there exactly once.
const APP = "SignedInApp.tsx";
const ROOT = "App.tsx";
const AUTH = "session/authController.ts";
const SOCKET = "events/eventSocket.ts";
const JOIN = "sync/joinedRefresh.ts";
const FIND = "screens/DiscoveryScreen.tsx";
const PROFILE = "screens/ProfileScreen.tsx";
const CHAT = "screens/ChatScreen.tsx";
const PANEL = "ui/ReportPanel.tsx";

// Suggested repairs, to show that the red probes can be green.
const guard = [
  { file: CHAT, from: 'import { FRIEND_CALLS_NOT_YET_TEXT } from "./NotYet";', to: 'import { FRIEND_CALLS_NOT_YET_TEXT } from "./NotYet";\nimport { elapsed, useTapGuard } from "../ui/tapGuard";' },
  { file: CHAT, from: "  const { set, reload } = history;\n", to: "  const { set, reload } = history;\n  const changedAt = useRef(Number.NEGATIVE_INFINITY);\n  const settled = useTapGuard(elapsed, changedAt, 1_000);\n  const choose = (next: Pick<ChatMessage, \"id\" | \"text\"> | null) => {\n    changedAt.current = elapsed();\n    setReporting(next);\n  };\n" },
  { file: CHAT, from: "onPress={() => setReporting({ id: message.id, text: message.text })}", to: "onPress={() => choose({ id: message.id, text: message.text })}" },
  { file: CHAT, from: "onBack={gone ? onGone : () => setReporting(null)}", to: "onBack={gone ? onGone : () => choose(null)}" },
  { file: CHAT, from: "onBack={gone ? onGone : onBack}", to: "onBack={gone ? onGone : () => (settled() ? onBack() : undefined)}" },
  { file: CHAT, from: "      openOnly={reporting !== null}\n", to: "      openOnly={reporting !== null}\n      blockReady={settled}\n" },
];
const clock = [
  { file: SOCKET, from: "timerDueAt = Date.now() + delayMs;", to: "timerDueAt = performance.now() + delayMs;" },
  { file: SOCKET, from: "lastAttemptAt = Date.now();", to: "lastAttemptAt = performance.now();" },
  { file: SOCKET, from: "Math.max(Date.now(), lastAttemptAt + firstWait())", to: "Math.max(performance.now(), lastAttemptAt + firstWait())" },
  { file: SOCKET, from: "scheduleOpen(Math.max(0, targetAt - Date.now()));", to: "scheduleOpen(Math.max(0, targetAt - performance.now()));" },
];
const floor = [
  { file: AUTH, from: "if (watch !== null && (past(watch.elapsedMs, this.monotonicNow()) || past(watch.dateMs, this.now().getTime()))) void", to: "const last = this.lastAsked;\n    if (watch !== null && (last === null || past(last.elapsedMs, this.monotonicNow()) || past(last.dateMs, this.now().getTime()))) void" },
];

module.exports = {
  fixGuard: guard, fixClock: clock, fixFloor: floor, fixAll: [...guard, ...clock, ...floor],
  // ---- A7h
  h1: { file: JOIN, from: "      missed(); // every time", to: "      if (!online()) missed(); // every time" },
  h2: { file: FIND, from: "if (pages.current !== 1 || browsing.current || query === null) return;", to: "if (pages.current < 1 || browsing.current || query === null) return;" },
  h3: { file: FIND, from: "if (pages.current !== 1 || browsing.current || query === null) return;", to: "if (pages.current !== 1 || query === null) return;" },
  h4: { file: FIND, from: "if (!rereads.current.isCurrent(mine) || !latest.current.isCurrent(at)) return;", to: "if (!rereads.current.isCurrent(mine)) return;" },
  h5: { file: PROFILE, from: "  useEffect(() => {\n    check();\n  }, []);\n", to: "" },
  h6: { file: APP, from: "    setCatchUps((count) => count + 1);\n", to: "" },
  h7: { file: APP, from: "resyncs={catchUps}", to: "resyncs={resyncs}" },
  h8: { file: FIND, from: "pages.current = cursor === undefined ? 1 : pages.current + 1;", to: "pages.current = 1;" },
  h9: { file: FIND, from: "items: current.items.filter((card) => card.accountId !== accountId)", to: "items: current.items" },
  h10: { file: FIND, from: "      browsing.current = false;\n      setError(messageFor(failure));", to: "      setError(messageFor(failure));" },
  // ---- A7i
  i1: { file: AUTH, from: "    this.countsFrom = this.asked + 1;\n    void this.maybeRenew(false);", to: "    void this.maybeRenew(false);" },
  i2: { file: AUTH, from: "return Math.max(spread, floor);", to: "return spread;" },
  i3: { file: AUTH, from: "if (!answered && !watch.retriedNoAnswer", to: "if (false && !watch.retriedNoAnswer" },
  i4: { file: AUTH, from: "if (!answered && !watch.retriedNoAnswer", to: "if (!answered" },
  i5: { file: SOCKET, from: "const scatter = backoff <= 4 * INITIAL_BACKOFF_MS ?", to: "const scatter = backoff === INITIAL_BACKOFF_MS ?" },
  i6: { file: SOCKET, from: "if (targetAt >= timerDueAt) return;", to: "if (targetAt > 0) return;" },
  i7: { file: SOCKET, from: "Math.max(Date.now(), lastAttemptAt + firstWait())", to: "Date.now()" },
  i8: { file: ROOT, from: "auth.connectionRefused(sessionToken, accepted)", to: "auth.connectionRefused(sessionToken)" },
  i9: { file: AUTH, from: "if (this.watch.dueMs <= this.monotonicNow() + wait) return;", to: "if (this.watch.dueMs > 0) return;" },
  i10: { file: APP, from: "            accepted = false;\n", to: "" },
  i11: { file: APP, from: "            accepted = true;\n            joined.opened();", to: "            accepted = true;\n            refusals = 0;\n            joined.opened();" },
  i12: { file: SOCKET, from: "    if (stopped) return;\n    backoff = INITIAL_BACKOFF_MS;\n", to: "    if (stopped) return;\n" },
  i13: { file: AUTH, from: "    this.lastAsked = null;\n", to: "" },
  // ---- A7h2: the four of F-T-052-346, as in the round before
  q21: { file: "ui/Underneath.tsx", from: "[covered, hidden]", to: "[covered]" },
  q23: { file: "viewmodel/practiceCard.ts", from: "touched.place === place", to: "touched.place !== -1" },
  q25: { file: "viewmodel/practiceCard.ts", from: "      setTimeout(() => {\n        if (touched === mine) touched = null;\n      }, 0);", to: "      if (touched === mine) touched = null;" },
  q28: { file: "ui/PracticeCard.tsx", from: "              guarded={model}\n", to: "" },
  // ---- A7j
  j1: { file: CHAT, from: "...(reporting === null ? {} : { messageId: reporting.id })", to: "...{}" },
  j2: { file: CHAT, from: "<Text>{reporting.text}</Text>", to: "<Text>{(history.data ?? []).at(-1)?.text}</Text>" },
  j3: { file: CHAT, from: "style={reportingMessage ? styles.hidden : styles.root}", to: "style={styles.root}" },
  j4: { file: CHAT, from: "accessibilityElementsHidden={reportingMessage}", to: "accessibilityElementsHidden={false}" },
  j5: { file: CHAT, from: "() => setReporting(null)} focusTitle>", to: "() => setReporting(null)}>" },
  j6: { file: CHAT, from: "{gone && reportingMessage ? null : (", to: "{reportingMessage ? null : (" },
  j7: { file: CHAT, from: "{gone && reportingMessage ? null : (", to: "{false ? null : (" },
  j8: { file: PANEL, from: "onOpenChange?.(isOpen);", to: "onOpenChange?.(open);" },
  j9: { file: PANEL, from: "openNow.current = isOpen;", to: "openNow.current = open;" },
  j10: { file: CHAT, from: "{gone && reportOnly ? <SaidError text={CHAT_GONE_REPORT_TEXT} /> : null}", to: "" },
  j11: { file: CHAT, from: "importantForAccessibility={reportingMessage ? \"no-hide-descendants\" : \"auto\"}", to: "importantForAccessibility=\"auto\"" },
  j12: { file: CHAT, from: "onBack={gone ? onGone : () => setReporting(null)}", to: "onBack={onGone}" },
};
