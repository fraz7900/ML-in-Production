// Review only (small bundle round 2, O): babel-jest with an older outbox or one planted fault, in memory. marks.txt proves put and ran.
const { createRequire } = require("node:module");
const { appendFileSync, readFileSync } = require("node:fs");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const marks = path.join(__dirname, "marks.txt");
const OLD = { main: "outbox-main.txt", round1: "outbox-round1.txt" };
const CLOSE = "    this.closed = true;\n    this.stopEvents();";
const START2 = "    if (this.closed) return 0;\n    this.older.delete(key);\n    this.written.set(key, this.clock + 1);\n";
const TRY2 = "    const since = this.attempt(request);\n    if (this.closed) return;\n    const key";
const FREE = ".finally(() => this.reportUnderWay(false))";
const FAULTS = {
  none: [],
  // The repairs taken away one by one
  resetBack: [[CLOSE, "    this.closed = true;\n    this.reportOnWay = false;\n    this.stopEvents();"]],
  noStart2: [[START2, "    this.older.delete(key);\n    this.written.set(key, this.clock + 1);\n"]],
  noTry2: [[TRY2, "    const since = this.attempt(request);\n    const key"]],
  // My own
  refuseClosed: [["    if (onWay && this.reportOnWay) return false;", "    if (onWay && (this.closed || this.reportOnWay)) return false;"]],
  start2Late: [[START2, "    this.older.delete(key);\n    this.written.set(key, this.clock + 1);\n    if (this.closed) return 0;\n"]],
  stuckRetry: [[FREE, ".finally(() => { if (!this.closed) this.reportUnderWay(false); })"]],
  stuckAll: [["    this.reportOnWay = onWay;\n", "    if (this.closed && !onWay) return true;\n    this.reportOnWay = onWay;\n"]],
  // Open box: the new guards act too often. The random runs must see it.
  openStart: [[START2, START2.replace("this.closed", "this.closed || this.older.size > 0")]],
  openTry: [[TRY2, TRY2.replace("if (this.closed)", "if (this.closed || this.older.size > 0)")]],
  tryGuardThrows: [[TRY2, "    const since = this.attempt(request);\n    if (this.closed) return new Promise(() => undefined);\n    const key"]],
};
module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    if (!FAULTS[fault] && !OLD[fault]) throw new Error(`no such fault ${fault}`);
    const change = (source, file) => {
      if (process.env.ASTRA === "1" && file.endsWith("/__tests__/f8bReportWords.test.ts")) {
        const helper = source.slice(source.indexOf("function world()"), source.indexOf("function sent("))
          .replace("function world()", "function scoped()")
          .replace("const api = new ApiClient", "const rootApi = new ApiClient")
          .replace("const box = new SafetyOutbox(api, new EventBus());", 'const scope = openScope({rootApi,session:{sessionToken:"token"} as never,onRejected:jest.fn()}); const api = scope.api; const box = safetyOutboxFor(scope)!;')
          .replace("return { box, form,", "return { scope, box, form,");
        return `${source}\n${helper}\n${readFileSync(path.join(__dirname, "extra.ts"), "utf8")}`;
      }
      if (!file.endsWith("/apps/mobile/src/viewmodel/safetyOutbox.ts")) return source;
      let text = OLD[fault] ? readFileSync(path.join(__dirname, OLD[fault]), "utf8") : source;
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
