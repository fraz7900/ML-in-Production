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
  // The repair of the stale touch: when the finger goes without a tap, nothing of it stays.
};
