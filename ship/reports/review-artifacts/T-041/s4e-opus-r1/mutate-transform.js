// babel-jest, plus one single-line fault chosen by S4E_MUT, applied in memory. No file in the repo changes.
const babelJest = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/babel-jest").default;
const inner = babelJest.createTransformer({ caller: { name: "metro", bundler: "metro", platform: "ios" }, configFile: false, presets: ["/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/babel-preset-expo"] });

const C = "src/calls/CallController.ts";
const MUTANTS = {
  gone_1999: [C, "PEER_GONE_SHOWN_MS = 2_000", "PEER_GONE_SHOWN_MS = 1_999"],
  end_19999: [C, "PEER_ABSENT_END_MS = 20_000", "PEER_ABSENT_END_MS = 19_999"],
  no_timer_clear_on_retire: [C, "    this.cancelPeerTimer();\n    this.cancelPeerTimer = noop;\n    this.releaseMedia", "    this.releaseMedia"],
  no_timer_clear_on_return: [C, "      this.cancelPeerTimer();\n      this.slot = {", "      this.slot = {"],
  no_read_before_active: [C, "    this.readPeer(); // before the move", "    // before the move"],
  no_read_after_subscribe: [C, "else if (this.isCurrent(active) && this.readPeer()) this.emit();", ""],
  absence_restarts: [C, "      if (slot.absentSinceMs !== null) return false;\n", ""],
  read_path_not_named: [C, "if (reason !== null) return this.retire(this.remoteEndReason(slot, reason));\n    if (slot.verifyPending", "if (reason !== null) return this.retire(reason);\n    if (slot.verifyPending"],
  event_path_not_named: [C, "return this.retire(this.remoteEndReason(slot, reason));\n    if (event.type", "return this.retire(reason);\n    if (event.type"],
  own_hangup_named: [C, "\"declined\" : \"hangup\");", "\"declined\" : this.remoteEndReason(slot, \"ended\"));"],
  show_gone_silent: [C, "goneShown: true };\n    this.emit();", "goneShown: true };"],
  not_accepted_lost: ["src/calls/tokenProvider.ts", "if (error.status === 403 && error.code === \"not_accepted\") return { kind: \"ended\" };", ""],
  all_403_ended: ["src/calls/tokenProvider.ts", "error.status === 403 && error.code === \"not_accepted\"", "error.status === 403"],
  sdk_no_leave_event: ["src/calls/sdkMediaRoom.ts", "[\"participantConnected\", \"participantDisconnected\"]", "[\"participantConnected\"]"],
  sdk_no_off: ["src/calls/sdkMediaRoom.ts", "for (const event of PEER_EVENTS) room.off(event, listener);", ""],
  media_no_listener: ["src/calls/liveKitMedia.ts", "this.detach.push(room.onPeerChange(() => this.notify()));", ""],
  overlay_not_live: ["src/ui/CallOverlay.tsx", "accessibilityLiveRegion=\"polite\" ", ""],
};

const name = process.env.S4E_MUT;
if (name && !MUTANTS[name]) throw new Error(`unknown mutant ${name}`);

function mutate(source, file) {
  if (!name) return source;
  const [target, from, to] = MUTANTS[name];
  if (!file.endsWith(target)) return source;
  if (source.split(from).length !== 2) throw new Error(`mutant ${name} does not match exactly once`);
  return source.replace(from, () => to);
}

module.exports = {
  ...inner,
  names: Object.keys(MUTANTS),
  canInstrument: false,
  process: (source, file, options) => inner.process(mutate(source, file), file, options),
  getCacheKey: (source, file, options) => `${inner.getCacheKey(mutate(source, file), file, options)}${name ?? "none"}`.slice(-60),
};
