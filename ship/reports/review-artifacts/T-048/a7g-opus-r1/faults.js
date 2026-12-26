// Review only: changes put into the source in memory. `from` must be there exactly once.
const APP = "SignedInApp.tsx";
const ROOT = "App.tsx";
const AUTH = "session/authController.ts";
const SOCKET = "events/eventSocket.ts";
const REGISTER = "screens/RegisterScreen.tsx";
module.exports = {
  // Suggested repairs, to show that the probes can be green.
  fix492: [
    { file: AUTH, from: "  connectionAccepted(): void {\n", to: "  connectionAccepted(): void {\n    this.countsFrom = this.asked + 1;\n" },
  ],
  fixScatter: { file: SOCKET, from: "const scatter = backoff === INITIAL_BACKOFF_MS ?", to: "const scatter = backoff <= 4 * INITIAL_BACKOFF_MS ?" },
  // ---- the rule (508)
  a1: { file: AUTH, from: "if (this.questionsOut > 0) {", to: "if (false) {" },
  a2: { file: AUTH, from: "      watch.cancel = this.schedule(() => void this.askWhileRefused(), WATCH_BUSY_MS);\n", to: "" },
  a3: { file: AUTH, from: "      this.questionsOut -= 1;\n", to: "" },
  a4: { file: AUTH, from: "const WATCH_FIRST_SPREAD_MS = 10 * 1000;", to: "const WATCH_FIRST_SPREAD_MS = 0;" },
  a5: { file: AUTH, from: "    this.endWatch();\n    this.countsFrom = this.asked + 1;", to: "    this.countsFrom = this.asked + 1;" },
  a6: { file: AUTH, from: "    this.endWatch();\n    this.countsFrom = this.asked + 1;", to: "    this.endWatch();" },
  a7: { file: AUTH, from: "connectionAccepted(): void {\n    void this.maybeRenew(false);", to: "connectionAccepted(): void {" },
  a8: { file: ROOT, from: "onOnline={() => auth.connectionAccepted()}", to: "onOnline={() => auth.connectionOpened()}" },
  a9: { file: ROOT, from: "      onOnline={() => auth.connectionAccepted()}\n", to: "" },
  // ---- standing (509)
  b1: { file: SOCKET, from: "const STOOD_AFTER_MS = 10_000;", to: "const STOOD_AFTER_MS = 3_000;" },
  b2: { file: SOCKET, from: "      clearTimeout(standing);\n      if (stopped) return;\n      options.onStatus(\"closed\")", to: "      if (stopped) return;\n      options.onStatus(\"closed\")" },
  b3: { file: SOCKET, from: "    stopped = true;\n    clearTimeout(standing);\n    if (timer", to: "    stopped = true;\n    if (timer" },
  b4: { file: SOCKET, from: "        backoff = INITIAL_BACKOFF_MS;\n        options.onStood", to: "        options.onStood" },
  b5: { file: APP, from: "          if (status === \"closed\") stood = false;\n", to: "" },
  b6: { file: APP, from: "          refusals = 0;\n          onStoodRef", to: "          onStoodRef" },
  b7: { file: APP, from: "(stood || ++refusals === REFUSALS_BEFORE_ASKING)", to: "(++refusals === REFUSALS_BEFORE_ASKING)" },
  b8: { file: APP, from: "(stood || ++refusals === REFUSALS_BEFORE_ASKING)", to: "(stood || ++refusals >= REFUSALS_BEFORE_ASKING)" },
  // ---- the dead key (507)
  c1: { file: AUTH, from: "|| this.keyDead() || this.token() !== this.watch.token)", to: "|| this.token() !== this.watch.token)" },
  c2: { file: AUTH, from: "if (this.view.barred !== null && !this.keyDead()) void this.checkAccount();", to: "if (this.view.barred !== null) void this.checkAccount();" },
  c3: { file: AUTH, from: "this.view.state.kind !== \"signedIn\" || this.keyDead()) return;", to: "this.view.state.kind !== \"signedIn\") return;" },
  c4: { file: AUTH, from: "    if (this.keyDead()) return; // already heard: a late 401 sends nothing again\n", to: "" },
  c5: { file: AUTH, from: "return this.refused !== null && this.view.deletion === \"unknown\";", to: "return this.refused !== null;" },
  c6: { file: AUTH, from: "return this.refused !== null && this.view.deletion === \"unknown\";", to: "return this.view.deletion === \"unknown\";" },
  c7: { file: AUTH, from: "this.view.barred !== null || this.keyDead() || this.watch !== null) return;", to: "this.view.barred !== null || this.watch !== null) return;" },
  // ---- A7g2
  d1: { file: ROOT, from: "      deleteScreen === null ? (\n        <Screen title=\"Yaarian\">", to: "      true ? (\n        <Screen title=\"Yaarian\">" },
  d2: { file: REGISTER, from: "useSpoken(seen ? shownError : null);", to: "useSpoken(shownError);" },
  d3: { file: REGISTER, from: "seen && invited ?", to: "invited ?" },
  d4: { file: REGISTER, from: "seen && tooOld ?", to: "tooOld ?" },
  d5: { file: "ui/tapGuard.ts", from: "if (began.current === mine) began.current = null;", to: "began.current = null;" },
  d6: { file: "ui/kit.tsx", from: "{...(onPressOut === undefined ? {} : { onPressOut })}", to: "" },
  d7: { file: "ui/kit.tsx", from: "{...(onPressIn === undefined ? {} : { onPressIn })}", to: "" },
  // ---- planted for the walk, at places of my choice
  v1: { file: "sync/joinedRefresh.ts", from: "      openedAt = performance.now();\n      go();", to: "      openedAt = performance.now();" },
  v2: { file: "ui/Underneath.tsx", from: "style={gone ? styles.gone : styles.all}", to: "style={styles.gone}" },
  v3: { file: "ui/ReportPanel.tsx", from: "    onOpenChange?.(open);\n", to: "    return onOpenChange?.(open);\n" },
  v4: { file: APP, from: "    setChatGone(true);\n", to: "" },
  v5: { file: "sync/joinedRefresh.ts", from: "    if (timer !== null) clearTimeout(timer);\n    timer = null;", to: "    timer = null;" },
  v6: { file: "screens/DeleteScreen.tsx", from: "if (guard()) onDelete();", to: "if (!guard()) onDelete();" },
  v7: { file: ROOT, from: "useEffect(() => screenShown(), [screenShown]);", to: "useEffect(() => (screenShown(), 5 as never), [screenShown]);" },
  v8: { file: AUTH, from: "this.update({ state: { kind: \"signedOut\" }, goodNews, ...(said", to: "this.update({ state: { kind: \"signedOut\" }, goodNews, ...(true ? {} : said" },
};
