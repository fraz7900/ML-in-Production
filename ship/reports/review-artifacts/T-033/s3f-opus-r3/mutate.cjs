// babel-jest, plus one named fault put into the source text on the way through (never into the files).
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian/node_modules";
const babelJest = require(`${NM}/babel-jest`).default;
const inner = babelJest.createTransformer({
  configFile: false,
  babelrc: false,
  presets: [`${NM}/babel-preset-expo`],
  caller: { name: "metro", bundler: "metro", platform: "ios" },
});

const FAULTS = {
  // Not a fault: a possible repair of 781, where the ended call does not say it the ordinary rule decides
  repair781: ["ui/ReportPanel.tsx", "? shownOnCall()\n", "? shownOnCall() || (Platform.OS === \"ios\" && !covered() && shownFor(personOf(request)))\n"],
  // 721: the covered chat speaks again
  coveredIgnored: ["ui/ReportPanel.tsx", "!covered() && ", ""],
  // 721: covered is always false in the wrapper
  neverUnder: ["ui/Underneath.tsx", "calls !== null && overlayShown(calls.snapshot())", "false"],
  // 721: silent, but still findable by the screen reader
  notHidden: ["ui/Underneath.tsx", "accessibilityElementsHidden={under} importantForAccessibility={under ? \"no-hide-descendants\" : \"auto\"}", ""],
  // 722: nothing waits
  noQueue: ["ui/ReportPanel.tsx", "(text, { queue })", "(text, { queue: false })"],
  // 723: the guard is gone
  noUnsentGuard: ["ui/ReportPanel.tsx", "if (unsent !== null && unsent !== keyOf(request)) return;", ""],
  // 725: the call's failure is not announced by hand
  noCallSpeech: ["ui/CallLayer.tsx", "shownOnCall={() => (outbox?.getSaidOnCall() ?? null) !== null && overlayShown(runtime.controller.snapshot())}", ""],
  // 725: the line stays a live region, so Android reads twice
  alwaysLive: ["ui/ReportPanel.tsx", "live={shownOnCall === undefined || lines.block.failed === null}", "live"],
  // 725: spoken also after the call was closed
  ignoreClosed: ["ui/CallLayer.tsx", "(outbox?.getSaidOnCall() ?? null) !== null && overlayShown(runtime.controller.snapshot())", "true"],
};

const name = process.env.MUT;
if (name !== undefined && FAULTS[name] === undefined) throw new Error(`no fault ${name}`);

const change = (source, file) => {
  if (name === undefined || !file.endsWith(FAULTS[name][0])) return source;
  const [, from, to] = FAULTS[name];
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file} exactly once`);
  return source.replace(from, to);
};

module.exports = {
  canInstrument: true,
  getCacheKey: (source, file, options) => inner.getCacheKey(change(source, file), file, options),
  process: (source, file, options) => inner.process(change(source, file), file, options),
};
