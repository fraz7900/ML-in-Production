// Review only: changes to what T-052 A7f and A7f2 brought (q), and what 302 asked for, for the head 39e70e17.
const APP = "SignedInApp.tsx", AUTH = "session/authController.ts", SOCKET = "events/eventSocket.ts", CHAT = "screens/ChatScreen.tsx";
const SEARCH = "screens/DiscoveryScreen.tsx", JOIN = "sync/joinedRefresh.ts", SAID = "ui/SaidError.tsx", CARD = "viewmodel/practiceCard.ts";
const old = require("./faults.js");
const pick = (...names) => Object.fromEntries(names.map((name) => [name, old[name]]));
module.exports = {
  ...old,
  ...pick("g6", "g8", "g13", "h3", "h4", "h6", "h10", "p5", "p10"),
  c5: { file: APP, from: "listed.length < MAX_LIST_ITEMS && ", to: "" },
  c6: { file: CHAT, from: "name={gone ? null : friendship.friendHandle}", to: "name={friendship.friendHandle}" },
  // order
  q1: { file: "screens/ProfileScreen.tsx", from: "!reads.current.isCurrent(mine) || !(failure", to: "!(failure" },
  q2: { file: SEARCH, from: "!rereads.current.isCurrent(mine) || ", to: "" },
  q3: { file: SEARCH, from: "!latest.current.isCurrent(at) || ", to: "" },
  q4: { file: SEARCH, from: " || pages.current !== had", to: "" },
  q5: { file: APP, from: "!nameReads.current.isCurrent(mine) || !(failure", to: "!(failure" },
  q6: { file: SEARCH, from: "    pages.current = 1;\n    setList", to: "    setList" },
  q7: { file: SEARCH, from: "    if (shown.current?.accountId !== accountId) return;\n", to: "" },
  // one refresh
  q8: { file: JOIN, from: "      openedAt = performance.now();\n", to: "" },
  q9: { file: JOIN, from: "timer !== null || (online()", to: "(online()" },
  q10: { file: JOIN, from: "(online() && performance.now()", to: "(performance.now()" },
  q11: { file: JOIN, from: "if (online()) return go();", to: "return go();" },
  q12: { file: JOIN, from: "    timer = setTimeout(go, RESYNC_HOLD_MS);\n", to: "" },
  q13: { file: APP, from: "  useEffect(() => joined.stop, [joined]);\n", to: "" },
  q35: { file: APP, from: '          socketOpen.current = status === "open";\n', to: "" },
  q36: { file: APP, from: "            joined.opened();\n", to: "            resyncRef.current();\n" },
  // waits
  q14: { file: SOCKET, from: "Math.floor(draw() * RECONNECT_SCATTER_MS) : 0", to: "0 : 0" },
  q15: { file: SOCKET, from: "backoff === INITIAL_BACKOFF_MS ? Math.floor(draw() * RECONNECT_SCATTER_MS) : 0", to: "Math.floor(draw() * RECONNECT_SCATTER_MS)" },
  q16: { file: AUTH, from: "this.chance() * WATCH_FIRST_SPREAD_MS", to: "0" },
  q17: { file: AUTH, from: "else this.watch.cancel = this.schedule(", to: "else this.schedule(" },
  // said when seen
  q18: { file: SAID, from: "if (!hidden) setDrawn(true);", to: "setDrawn(true);" },
  q19: { file: SAID, from: "drawn || !hidden ? text : null", to: "text" },
  q20: { file: SAID, from: "drawn || !hidden ? text : null", to: "!hidden ? text : null" },
  q21: { file: "ui/Underneath.tsx", from: "[covered, hidden]", to: "[covered]" },
  // the touch
  q22: { file: CARD, from: "ready ? place : -1", to: "place" },
  q23: { file: CARD, from: "touched.place === place", to: "touched.place !== -1" },
  q24: { file: CARD, from: "        if (touched === mine) touched = null;\n", to: "" },
  q25: { file: CARD, from: "      setTimeout(() => {\n        if (touched === mine) touched = null;\n      }, 0);", to: "      if (touched === mine) touched = null;" },
  q26: { file: CARD, from: "(free() || !moved)", to: "(ready || !moved)" },
  q27: { file: "ui/PracticeCard.tsx", from: "{...(guarded === undefined ? {} : { onPressIn: guarded.touch, onPressOut: guarded.lift })}", to: "" },
  q28: { file: "ui/PracticeCard.tsx", from: "              guarded={model}\n", to: "" },
  q29: { file: "ui/PracticeCard.tsx", from: "model.yes(requestId)} guarded={model}", to: "model.yes(requestId)}" },
  q30: { file: "ui/PracticeCard.tsx", from: "model.notNow(requestId)} quiet guarded={model}", to: "model.notNow(requestId)} quiet" },
  q31: { file: "ui/PracticeReport.tsx", from: "              blockReady={blockReady}\n", to: "" },
  q32: { file: "ui/ReportPanel.tsx", from: "{...(blockReady?.pressIn === undefined ? {} : { onPressIn: blockReady.pressIn })}", to: "" },
  q33: { file: "ui/ReportPanel.tsx", from: "{...(blockReady?.pressOut === undefined ? {} : { onPressOut: blockReady.pressOut })}", to: "" },
  q34: { file: "ui/PracticeReport.tsx", from: "useRef(elapsed()), CARD_GUARD_MS)", to: "useRef(elapsed()), 0)" },
  q37: { file: CARD, from: "if (touched === mine) touched = null;", to: "touched = null;" },
  // review probes: short waits, so that old probes with real time can wait for a return
  fast: [{ file: JOIN, from: "RESYNC_JOIN_MS = 2_000", to: "RESYNC_JOIN_MS = 20" }, { file: JOIN, from: "RESYNC_HOLD_MS = 5_000", to: "RESYNC_HOLD_MS = 40" },
    { file: SOCKET, from: "RECONNECT_SCATTER_MS = 5_000", to: "RECONNECT_SCATTER_MS = 0" }, { file: AUTH, from: "WATCH_FIRST_SPREAD_MS = 10 * 1000", to: "WATCH_FIRST_SPREAD_MS = 0" }],
};
