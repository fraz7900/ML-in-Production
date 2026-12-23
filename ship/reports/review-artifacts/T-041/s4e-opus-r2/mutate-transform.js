// babel-jest, plus one single-line fault chosen by S4E_MUT, applied in memory. No file in the repo changes.
const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian";
const babelJest = require(`${ROOT}/node_modules/babel-jest`).default;
const inner = babelJest.createTransformer({ caller: { name: "metro", bundler: "metro", platform: "ios" }, configFile: false, presets: [`${ROOT}/node_modules/babel-preset-expo`] });

const C = "src/calls/CallController.ts";
const MUTANTS = {
  only_not_accepted: ["src/calls/tokenProvider.ts", "if (error.status === 403) return", "if (error.status === 403 && error.code === \"not_accepted\") return"],
  only_two_codes: ["src/calls/tokenProvider.ts", "if (error.status === 403) return", "if (error.status === 403 && (error.code === \"not_accepted\" || error.code === \"not_friends\")) return"],
  gone_1999: [C, "PEER_GONE_SHOWN_MS = 2_000", "PEER_GONE_SHOWN_MS = 1_999"],
  end_19999: [C, "PEER_ABSENT_END_MS = 20_000", "PEER_ABSENT_END_MS = 19_999"],
  no_timer_clear_on_retire: [C, "    this.cancelPeerTimer();\n    this.cancelPeerTimer = noop;\n    this.releaseMedia", "    this.releaseMedia"],
  absence_restarts: [C, "      if (slot.absentSinceMs !== null) return false;\n", ""],
  hangup_reason_named: [C, "return reason === \"ended\" && waited", "return waited"],
  sdk_no_off: ["src/calls/sdkMediaRoom.ts", "for (const event of PEER_EVENTS) room.off(event, listener);", ""],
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
