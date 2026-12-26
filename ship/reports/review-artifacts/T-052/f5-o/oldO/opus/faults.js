// My own faults at 258e6b2f. Each: { file (under src/, or App.tsx), from (exactly one place), to }.
const REQ = "screens/RequestsScreen.tsx", CHAT = "screens/ChatScreen.tsx", GUARD = "ui/tapGuard.ts", PANEL = "ui/ReportPanel.tsx", AUTH = "session/authController.ts";
const FIND = "screens/DiscoveryScreen.tsx", PROF = "screens/ProfileScreen.tsx", LOAD = "hooks/loaderStore.ts", LATE = "viewmodel/latestOnly.ts", APP = "SignedInApp.tsx", FORM = "screens/ProfileSetupScreen.tsx", SOCK = "events/eventSocket.ts";
module.exports = {
  // T-048
  a1: { file: AUTH, from: "asked < this.liftMark) return;", to: "asked <= this.liftMark) return;" }, // every real suspension is ignored
  a2: { file: AUTH, from: "if (this.view.barred !== null) this.liftMark += 1;", to: "this.liftMark += 1;" },
  a3: { file: AUTH, from: "if (this.view.barred !== null) this.liftMark += 1;", to: "" },
  a4: { file: "session/appOwner.ts", from: "controller?.currentAsked() ?? 0", to: "0" },
  p1: { file: PANEL, from: "if (formKeyRef.current !== sentFormKey) return;", to: "" },
  p2: { file: PANEL, from: "if (categoryRef.current === sentCategory) setOpen(false);", to: "setOpen(false);" },
  p3: { file: PANEL, from: "setSentSnapshot(`${sentCategory} ${sentMessageId} `);", to: "" },
  p4: { file: PANEL, from: "if (isOpen && !inCall && !formGuard()) return;", to: "" },
  p5: { file: PANEL, from: "if (inCall) return performBlock();", to: "" },
  p6: { file: PANEL, from: "if (!confirmGuard()) return;", to: "" },
  p7: { file: PANEL, from: "    blockCame.current = now();\n    formOpenedAt.current = now();", to: "" },
  p8: { file: PANEL, from: "if (blockReady?.() === false) return;", to: "" },
  c1: { file: CHAT, from: "if (gone) closed.current = true;", to: "" },
  c2: { file: CHAT, from: "if (backGuard()) onBack();", to: "onBack();" },
  c3: { file: CHAT, from: "if (backGuard()) setReporting(null);", to: "setReporting(null);" },
  s5: { file: SOCK, from: "if (wasAccepted) lastAttemptAt = elapsed();", to: "" },
  // T-052
  g1: { file: GUARD, from: "if (ended.current === mine) ended.current = null;", to: "" },
  g2: { file: GUARD, from: "active.current = { at: active.current.at, count: remaining };", to: "active.current = { at: now(), count: remaining };" },
  l1: { file: LOAD, from: "if (request <= this.answered || this.inFlight.size > 0) return;", to: "if (request <= this.answered) return;" },
  l2: { file: LATE, from: "return token > answered && inFlight.size === 0;", to: "return token > answered;" },
  l3: { file: LOAD, from: "if (options?.silent === true && this.snapshot.data !== null) {", to: "if (options?.silent === true) {" },
  f1: { file: FIND, from: "      refreshDue.current = true;\n", to: "" },
  f2: { file: FIND, from: "    browsing.current = false;\n    refreshDue.current = false;\n    pages.current = 0;", to: "    pages.current = 0;" },
  f3: { file: FIND, from: "if (!latest.current.answer(mine)) return;\n      setList(appendPage(EMPTY_DISCOVERY, withoutBlocked(page)));", to: "setList(appendPage(EMPTY_DISCOVERY, withoutBlocked(page)));" },
  r1: { file: REQ, from: ".filter((e) => e.seq > readStartSeq.current)", to: "" },
  r2: { file: REQ, from: "      recordChange(updated);", to: "" },
  // T-054
  h1: { file: PROF, from: "key={sendKey}", to: 'key="send"' },
  h2: { file: PROF, from: "if (pressOffer.current !== null && pressOffer.current !== picked.key) {", to: "if (false) {" },
  h3: [{ file: PROF, from: "key={sendKey}", to: 'key="send"' }, { file: PROF, from: "if (pressOffer.current !== null && pressOffer.current !== picked.key) {", to: "if (false) {" }],
  h4: { file: PROF, from: "if (!asking && !sendGuard()) return;", to: "" },
  h5: { file: PROF, from: "setSent(true);", to: "" },
  h6: { file: PROF, from: "selected={questionKey === item.key} disabled={sending}", to: "selected={questionKey === item.key}" },
  // T-055
  t1: { file: PROF, from: "setCurrent(fresh);", to: "" },
  t2: { file: FIND, from: "blockedIds.current.add(accountId);", to: "" },
  t3: { file: APP, from: "    navGen.current += 1;\n    pendingLanding.current = null;", to: "" },
  t4: { file: APP, from: "if (!friends.loading) pendingLanding.current = null;", to: "" },
  t5: { file: REQ, from: "if (mounted.current && action", to: "if (action" },
  t6: { file: FORM, from: "if (!askingLeave) handleBack?.();", to: "" },
  t7: { file: FORM, from: "if (askingLeave) Keyboard.dismiss();", to: "" },
  t8: { file: FORM, from: "const next = update(latestDraft.current);", to: "const next = update(draft);" },
  t9: { file: FORM, from: "const current = latestDraft.current;", to: "const current = draft;" },
};
