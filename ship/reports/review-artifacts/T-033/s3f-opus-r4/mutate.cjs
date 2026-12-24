// babel-jest, plus one named fault put into the source text on the way through (never into the files).
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian/node_modules";
const babelJest = require(`${NM}/babel-jest`).default;
const inner = babelJest.createTransformer({
  configFile: false,
  babelrc: false,
  presets: [`${NM}/babel-preset-expo`],
  caller: { name: "metro", bundler: "metro", platform: "ios" },
});

const PANEL = "ui/ReportPanel.tsx";
const FAULTS = {
  coveredIgnored: [PANEL, "!covered() && ", ""], // 721
  neverUnder: ["ui/Underneath.tsx", "calls !== null && overlayShown(calls.snapshot())", "false"], // 721
  notHidden: ["ui/Underneath.tsx", 'accessibilityElementsHidden={under} importantForAccessibility={under ? "no-hide-descendants" : "auto"}', ""], // 721
  noQueue: [PANEL, "(text, { queue })", "(text, { queue: false })"], // 722
  noUnsentGuard: [PANEL, "if (unsent.failed !== null && unsent.failed !== keyOf(request) && unsent.attempt > attempt) return;", ""], // 723
  oldGuard: [PANEL, " && unsent.attempt > attempt) return;", ") return;"], // 783
  lastFailureWins: [PANEL, "failure && held.attempt > attempt ? { ...held, text } : ", ""], // 783, the order of failures
  goneSpeaks: [PANEL, "!covered() && shownFor(personOf(request));", "!covered();"], // 802, 801: controls that are gone speak
  androidByHand: [PANEL, 'Platform.OS === "ios" && ', ""], // Android would hear it twice
  blockNotLive: [PANEL, "<Notice text={lines.block.text} live />", "<Notice text={lines.block.text} />"], // Android would hear nothing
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
