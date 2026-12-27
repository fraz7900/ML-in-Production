// Review only (small bundle, O): babel-jest with the base outbox or one planted fault, in memory. marks.txt proves put and ran.
const { createRequire } = require("node:module");
const { appendFileSync, readFileSync } = require("node:fs");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const marks = path.join(__dirname, "marks.txt");
const START = "    if (this.closed) return 0;\n";
const RETRY = "      !this.closed && report && this.reportUnderWay(true)";
const RESET = "    this.reportOnWay = false;\n    this.stopEvents();";
const GUARD = "    if (this.closed) return;\n    const since = this.attempt(request);";
const TAKE = "    if (onWay && this.reportOnWay) return false;";
const FAULTS = {
  // Point 1
  startAfterWritten: [[START, ""], ["    return this.attempt(request);\n  }\n\n  /** A screen's", "    if (this.closed) return 0;\n    return this.attempt(request);\n  }\n\n  /** A screen's"]],
  startOnlyReports: [[START, '    if (this.closed && request.kind === "report") return 0;\n']],
  // Point 2
  noSendGuard: [[GUARD, "    const since = this.attempt(request);"]],
  sendGuardOnlyBlock: [[GUARD, '    if (this.closed && request.kind === "block") return;\n    const since = this.attempt(request);']],
  noRetryGuard: [[RETRY, "      report && this.reportUnderWay(true)"]],
  noReset: [[RESET, "    this.stopEvents();"]],
  // Point 3: an open box
  startAlwaysZero: [[START, "    if (this.closed || this.reportOnWay) return 0;\n"]],
  guardWhenOnWay: [[GUARD, "    if (this.closed || this.people.some((p) => p.sending)) return;\n    const since = this.attempt(request);"]],
  // My advice for 870, 871 and 872 in one; the reset in close() stays
  advice2: [[TAKE, "    if (onWay && (this.closed || this.reportOnWay)) return false;"],
    ["    this.older.delete(key);\n    this.written.set(key, this.clock + 1);", "    if (this.closed) return 0;\n    this.older.delete(key);\n    this.written.set(key, this.clock + 1);"],
    ["    const since = this.attempt(request);\n    const key", "    const since = this.attempt(request);\n    if (this.closed) return;\n    const key"]],
  // First try (without the reset): the builder's own report case is red with it
  advice: [[RESET, "    this.stopEvents();"], [TAKE,"    if (onWay && (this.closed || this.reportOnWay)) return false;"],
    ["    const since = this.attempt(request);\n    const key", "    const since = this.attempt(request);\n    if (this.closed) return;\n    const key"]],
};

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    if (fault !== "none" && fault !== "base" && !FAULTS[fault]) throw new Error(`no such fault ${fault}`);
    const change = (source, file) => {
      if (!file.endsWith("/apps/mobile/src/viewmodel/safetyOutbox.ts")) return source;
      let text = fault === "base" ? readFileSync(path.join(__dirname, "base-safetyOutbox.txt"), "utf8") : source;
      for (const [from, to] of FAULTS[fault] ?? []) {
        if (text.split(from).length !== 2) throw new Error(`fault ${fault}: ${text.split(from).length - 1} places`);
        text = text.replace(from, () => to);
      }
      appendFileSync(marks, `put ${fault}\n`);
      return `${text}\nrequire("node:fs").appendFileSync(${JSON.stringify(marks)}, "ran ${fault}\\n");\n`;
    };
    return { ...real, process: (source, file, rest) => real.process(change(source, file), file, rest) };
  },
};
