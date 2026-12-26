// Review only: changes put into the source in memory. `from` must be there exactly once.
// `fix` is the one-line repair of F-T-052-286, so that the rest of A7b1 can be judged with a real React.
const fix = {
  file: "ui/ReportPanel.tsx",
  from: "useEffect(() => onOpenChange?.(open), [open, onOpenChange]);",
  to: "useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);",
};
const also = (...more) => [fix, ...more];
const CHAT = "screens/ChatScreen.tsx";
const APP = "SignedInApp.tsx";
const AUTH = "session/authController.ts";
const SOCKET = "events/eventSocket.ts";
const REGISTER = "screens/RegisterScreen.tsx";
module.exports = {
  fix,
  // The list of friends closes nothing.
  c1: also({ file: CHAT, from: "wasGone || unlisted || history", to: "wasGone || history" }),
  // The 404 of the history closes nothing.
  c2: also({ file: CHAT, from: ' || history.errorCode === "not_found";', to: ";" }),
  // Any failure of the history closes the chat.
  c3: also({ file: CHAT, from: 'history.errorCode === "not_found"', to: "history.errorCode !== null" }),
  // The form is closed with the chat.
  c4: also({ file: CHAT, from: "if (formOpen.current) setReportOnly(true);\n    else onGone();", to: "onGone();" }),
  // A full list (200) counts as whole.
  c5: also({ file: APP, from: "listed.length < MAX_LIST_ITEMS && ", to: "" }),
  // The name stays with the report form.
  c6: also({ file: CHAT, from: "name={gone ? null : friendship.friendHandle}", to: "name={friendship.friendHandle}" }),
  // Nothing is read again when the socket opens.
  c7: also({ file: APP, from: "            resyncRef.current();\n            practiceRef", to: "            practiceRef" }),
  // ---- A7b2 (without `fix`: another base)
  g1: { file: 'ui/tapGuard.ts', from: 'began.current = now();', to: '' },
  g2: { file: 'ui/tapGuard.ts', from: 'performance.now();', to: 'Date.now();' },
  g3: { file: 'ui/tapGuard.ts', from: 'began.current = null;', to: '' },
  g4: { file: 'ui/useCallArrival.ts', from: 'if (wasHidden.current && !hidden) since.current = now();', to: '' },
  g5: { file: 'ui/CallLayer.tsx', from: 'unreachable || saidBefore ? null', to: 'saidBefore ? null' },
  g6: { file: 'ui/CallLayer.tsx', from: 'useSpoken(unreachable ? null : (model?.time ?? null));', to: 'useSpoken(model?.time ?? null);' },
  g7: { file: 'ui/CallLayer.tsx', from: 'runtime?.acceptEnabled, unreachable)', to: 'runtime?.acceptEnabled)' },
  g8: { file: 'ui/CallLayer.tsx', from: 'options.now ?? elapsed', to: 'options.now ?? Date.now' },
  g9: { file: 'ui/CallOverlay.tsx', from: ' onPressIn={() => ready.pressIn?.()}', to: '' },
  g10: { file: 'screens/DeleteScreen.tsx', from: ' onPressIn={guard.pressIn}', to: '' },
  g11: { file: 'screens/ConfirmScreen.tsx', from: ' onPressIn={guard.pressIn}', to: '' },
  g12: { file: 'screens/SuspendedScreen.tsx', from: ' onPressIn={guard.pressIn}', to: '' },
  g13: { file: 'ui/kit.tsx', from: '{...(onPressIn === undefined ? {} : { onPressIn })}', to: '' },
  h1: { file: 'App.tsx', from: ' unknown={view.deletion === "unknown"}', to: '' },
  h2: { file: 'App.tsx', from: '<SaidError text={view.error} good />', to: '<SaidError text={view.error} />' },
  h3: { file: 'session/authController.ts', from: '    stopWaiting?.();\n', to: '' },
  h4: { file: 'session/authController.ts', from: 'failed: true }, goodNews: false, error', to: 'failed: true }, error' },
  h5: { file: 'session/authController.ts', from: '    this.refused = null; // nothing of the ending sign-in stays (F-T-052-281)\n', to: '' },
  h6: { file: 'session/authController.ts', from: '    this.refused = null;\n    const ending = ', to: '    const ending = ' },
  h7: { file: 'session/authController.ts', from: '    this.forgettings += 1;\n', to: '' },
  h8: { file: 'session/authController.ts', from: 'farewell === null ? undefined : this.schedule', to: 'true ? undefined : this.schedule' },
  h9: { file: 'screens/RegisterScreen.tsx', from: ' && !(error === CODE_MISSING_TEXT && code === "")', to: '' },
  h10: { file: 'screens/RegisterScreen.tsx', from: ' && code === "")', to: ')' },
  // ---- A7c and A7d together, at ff150c47
  // the watch
  w1: { file: AUTH, from: 'if (watch === null || watch.asking) return;', to: 'if (watch === null) return;' },
  w2: { file: AUTH, from: '    watch.cancel();\n    watch.asking', to: '    watch.asking' },
  w3: { file: AUTH, from: '    this.endWatch();\n    this.countsFrom = this.asked + 1;', to: '    this.countsFrom = this.asked + 1;' },
  w4: { file: AUTH, from: '    this.endWatch();\n    this.countsFrom = this.asked + 1;', to: '    this.endWatch();' },
  w5: { file: AUTH, from: 'past(watch.elapsedMs, this.monotonicNow()) || ', to: '' },
  w6: { file: AUTH, from: ' || past(watch.dateMs, this.now().getTime())', to: '' },
  w7: { file: AUTH, from: 'const WATCH_ON_RETURN_MS = 60 * 1000;', to: 'const WATCH_ON_RETURN_MS = 0;' },
  w8: { file: AUTH, from: '(this.view.barred !== null || this.token() !== this.watch.token)', to: '(this.token() !== this.watch.token)' },
  w9: { file: AUTH, from: '(this.view.barred !== null || this.token() !== this.watch.token)', to: '(this.view.barred !== null)' },
  w10: { file: AUTH, from: 'this.view.barred !== null || this.watch !== null) return;', to: 'this.view.barred !== null) return;' },
  w11: { file: AUTH, from: 'WATCH_EVERY_MS + Math.floor(this.chance() * WATCH_SPREAD_MS)', to: 'WATCH_EVERY_MS' },
  w12: { file: AUTH, from: '      watch.asking = false;\n', to: '' },
  w13: { file: AUTH, from: 'if (answer !== TIMEOUT) this.countsFrom = asked;', to: '' },
  w14: { file: AUTH, from: 'asked !== this.asked : asked', to: 'false : asked' },
  w15: { file: APP, from: 'refusals = 0;\n            resync', to: 'resync' },
  w16: { file: APP, from: 'status === "closed" && !open && ++refusals', to: 'status === "closed" && ++refusals' },
  // what the tests that went away once held
  n1: { file: AUTH, from: 'if (this.token() !== token || this.view.barred !== null || this.watch !== null) return;', to: 'if (this.view.barred !== null || this.watch !== null) return;' },
  n2: { file: AUTH, from: '      this.holdForTheHour(attempt);\n', to: '' },
  n3: { file: AUTH, from: 'if (this.returnedDuringAttempt) void this.maybeRenew(false);', to: '' },
  n4: { file: AUTH, from: '      this.returnedDuringAttempt = true;\n      return;\n', to: '      this.returnedDuringAttempt = true;\n' },
  // after the end
  e1: { file: SOCKET, from: 'if (stopped || current.protocol !== subprotocol) return;', to: 'if (current.protocol !== subprotocol) return;' },
  e2: { file: SOCKET, from: '      if (stopped) return;\n      if (current.protocol', to: '      if (current.protocol' },
  e3: { file: SOCKET, from: '      if (stopped) return;\n      options.onStatus("closed");', to: '      options.onStatus("closed");' },
  e4: { file: AUTH, from: 'this.update({}); // its scope', to: '// its scope' },
  e5: { file: 'App.tsx', from: 'if (scope === null) {', to: 'if (false) {' },
  e6: { file: AUTH, from: 'if (this.view.deletion !== null) this.refused = rejectedToken;', to: '' },
  // words
  t1: { file: 'api/client.ts', from: 'const code = wordOf(new ApiError(word, response.status));', to: 'const code = word;' },
  t2: { file: 'api/errors.ts', from: 'suspended: [403, 409],', to: 'suspended: [403],' },
  t3: { file: 'api/errors.ts', from: 'internal: [500, 503],', to: 'internal: [500],' },
  t4: { file: 'api/errors.ts', from: 'day_limit: [429],', to: 'day_limit: [429, 409],' },
  t5: { file: 'api/errors.ts', from: 'ring_expired: [403, 409],', to: 'ring_expired: [409],' },
  // registration
  r1: { file: AUTH, from: 'if (sent !== undefined) this.endUnwanted(sent);', to: '' },
  r2: { file: AUTH, from: 'closeAccount, invitation, signal);', to: 'closeAccount, invitation);' },
  r3: { file: REGISTER, from: 'useSpoken(seen ? shownError : null);', to: 'useSpoken(shownError);' },
  r4: { file: REGISTER, from: 'seen && invited ?', to: 'invited ?' },
  r5: { file: REGISTER, from: 'seen && tooOld ?', to: 'tooOld ?' },
  // the report's words, the effect, the touch
  p1: { file: CHAT, from: 'if (formOpen.current || (outbox?.draft(friendship.friend) ?? "") !== "")', to: 'if (formOpen.current)' },
  p2: { file: 'screens/ProfileScreen.tsx', from: 'if (formOpen.current || (outbox?.draft(profile.accountId) ?? "") !== "")', to: 'if (formOpen.current)' },
  p3: { file: 'ui/ReportPanel.tsx', from: '    onOpenChange?.(open);\n', to: '    return onOpenChange?.(open);\n' },
  p4: { file: 'ui/tapGuard.ts', from: 'if (began.current === mine) began.current = null;', to: '' },
  p5: { file: 'ui/tapGuard.ts', from: 'if (began.current === mine) began.current = null;', to: 'began.current = null;' },
  p6: { file: 'ui/CallOverlay.tsx', from: 'onPressOut={() => ready.pressOut?.()}', to: '' },
  p7: { file: 'screens/ConfirmScreen.tsx', from: ' onPressOut={guard.pressOut}', to: '' },
  p8: { file: 'screens/DeleteScreen.tsx', from: ' onPressOut={guard.pressOut}', to: '' },
  p9: { file: 'screens/SuspendedScreen.tsx', from: ' onPressOut={guard.pressOut}', to: '' },
  p10: { file: 'ui/kit.tsx', from: '{...(onPressOut === undefined ? {} : { onPressOut })}', to: '' },
  // storage, scope
  s1: { file: 'session/sessionStore.ts', from: '      await this.refuseSilentErase(raw);\n', to: '' },
  s2: { file: 'session/sessionStore.ts', from: 'mark.owners.length === 0 ? later : ', to: '' },
  s3: { file: 'sync/sessionScope.ts', from: ' && (method !== "GET" || this.phase !== "draining")', to: '' },
  s4: { file: 'sync/sessionScope.ts', from: 'born === this.era && this.mayAsk() && ', to: 'this.mayAsk() && ' },
};
