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
const BOX = "ui/SafetyNotices.tsx";
const OUT = "viewmodel/safetyOutbox.ts";
const FAULTS = {
  // 861
  sendingGreys: [BOX, "disabled={noBlock && noReport}", "disabled={newest.sending || (noBlock && noReport)}"],
  blockGreyByReport: [BOX, "disabled={noBlock && noReport}", "disabled={noBlock || noReport}"],
  neverGrey: [BOX, "disabled={noBlock && noReport}", "disabled={false}"],
  blockTwice: [OUT, "person.sending ? undefined : person.requests", "person.requests"],
  // 862
  closesAlways: [PANEL, "chosen.current === tapped && setOpen(false)", "setOpen(false)"],
  closesNever: [PANEL, "chosen.current === tapped && setOpen(false)", "undefined"],
  noReason: [PANEL, "chosen.current = `${category} ${target.messageId}`", "chosen.current = `${target.messageId}`"],
  noMessage: [PANEL, "chosen.current = `${category} ${target.messageId}`", "chosen.current = `${category}`"],
  // 863
  silentPlace: [OUT, "this.reportOnWay = onWay;\n    this.publish(this.people);", "this.reportOnWay = onWay;"],
  silentFree: [OUT, "this.reportOnWay = onWay;\n    this.publish(this.people);", "this.reportOnWay = onWay;\n    if (onWay) this.publish(this.people);"],
  // 864
  handedBack: [OUT, "if (report !== undefined) this.said = this.said.filter((item) => keyOf(item.request) !== keyOf(report));", ""],
  closesAllSaid: [OUT, "if (report !== undefined) this.said = this.said.filter((item) => keyOf(item.request) !== keyOf(report));", "this.said = [];"],
  // 865
  staysFront: [OUT, 'if (request.kind === "report") this.putBehind(request);', ""],
  behindDropsOthers: [OUT, "requests: [request, ...others(person)]", "requests: [request]"],
  behindDropsSelf: [OUT, "requests: [request, ...others(person)]", "requests: others(person).length > 0 ? others(person) : [request]"],
};

const name = process.env.MUT;
if (name !== undefined && name !== "base" && FAULTS[name] === undefined) throw new Error(`no fault ${name}`);

// MUT=base: the three app files as they were at 7f0ca301 (texts in ./old).
const OLD = ["src/ui/ReportPanel.tsx", "src/ui/SafetyNotices.tsx", "src/viewmodel/safetyOutbox.ts"];

const change = (source, file) => {
  if (name === "base") {
    const old = OLD.find((path) => file.endsWith(`apps/mobile/${path}`));
    return old === undefined ? source : require("node:fs").readFileSync(`${__dirname}/old/${old.split("/").pop()}`, "utf8");
  }
  if (name === undefined || !file.endsWith(FAULTS[name][0])) return source;
  const [, from, to] = FAULTS[name];
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file} exactly once`);
  return source.replace(from, () => to);
};

module.exports = {
  canInstrument: true,
  getCacheKey: (source, file, options) => inner.getCacheKey(change(source, file), file, options),
  process: (source, file, options) => inner.process(change(source, file), file, options),
};
