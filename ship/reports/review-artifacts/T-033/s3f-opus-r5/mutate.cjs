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
  // the one place for a report
  noGuard: [OUT, "if (onWay && this.reportOnWay) return false;", ""],
  neverFreed: [PANEL, ".finally(() => outbox?.reportUnderWay(false))", ""],
  freedEarly: [PANEL, ", () => setOpen(false)).finally(() => outbox?.reportUnderWay(false));", ", () => setOpen(false)).finally(() => undefined);"],
  retryNeverFrees: [OUT, ".finally(() => this.reportUnderWay(false))", ""],
  retryIgnoresPlace: [OUT, "report && this.reportUnderWay(true) ?", "report ?"],
  silentPlace: [OUT, "this.reportOnWay = onWay;\n    this.publish(this.people);", "this.reportOnWay = onWay;"],
  buttonNotGrey: [PANEL, "disabled={reportOnWay || category === null}", "disabled={category === null}"],
  notBusy: [PANEL, " busy={reportOnWay}", ""],
  oldWord: [PANEL, 'reportOnWay ? "Sending…" : "Send report"', '"Send report"'],
  // failures are held
  olderDropped: [OUT, 'if (request.kind === "report") this.toBox((item) => item.request.kind === "report" && keyOf(item.request) !== key);', 'if (request.kind === "report") this.said = this.said.filter((item) => item.request.kind !== "report");'],
  olderStaysSaid: [OUT, 'if (request.kind === "report") this.toBox((item) => item.request.kind === "report" && keyOf(item.request) !== key);\n', 'if (request.kind === "report") void key;\n'],
  closeAll: [OUT, "requests: reportsOf(person).slice(0, -1)", "requests: []"],
  closeOldest: [OUT, "reportsOf(person).slice(0, -1)", "reportsOf(person).slice(1)"],
  retryOldest: [OUT, "reportsOf(person).at(-1)", "reportsOf(person).at(0)"],
  // a Block is not held up
  blockWaits: [BOX, "reportOnWay && reports === newest?.requests.length", "reportOnWay"],
  boxNeverWaits: [BOX, "disabled={newest.sending || waits}", "disabled={newest.sending}"],
  sendingStays: [OUT, ".then(() => this.setSending(accountId, false))", ""],
  // NOT a fault: a possible repair of F1. Grey only when neither the Block nor the report could go; `retry` already copes.
  repairF1: [BOX, "disabled={newest.sending || waits}", "disabled={(newest.sending || reports === newest.requests.length) && (reportOnWay || reports === 0)}"],
  noMore: [BOX, "Math.max(0, reports - 1)", "0"],
};

const name = process.env.MUT;
if (name !== undefined && name !== "base" && FAULTS[name] === undefined) throw new Error(`no fault ${name}`);

// MUT=base: the four app files as they were at ea0f8c39 (texts in ./old).
FAULTS.base = ["", "", ""];
const OLD = { "src/ui/ReportPanel.tsx": 1, "src/ui/SafetyNotices.tsx": 1, "src/ui/kit.tsx": 1, "src/viewmodel/safetyOutbox.ts": 1 };

const change = (source, file) => {
  if (name === "base") {
    const old = Object.keys(OLD).find((path) => file.endsWith(`apps/mobile/${path}`));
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
