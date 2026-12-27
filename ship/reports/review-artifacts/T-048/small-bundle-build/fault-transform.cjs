const { appendFileSync } = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const appRequire = createRequire(path.resolve(__dirname, "../../projects/yaarian/apps/mobile/package.json"));
const target = path.resolve(__dirname, "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts");

const guards = {
  started: "    if (this.closed) return 0;\n",
  sendAgain: "    if (this.closed) return;\n    const since = this.attempt(request);",
  reportAfterBlock: "!this.closed && report && this.reportUnderWay(true)",
  reportOnWayReset: "    this.closed = true;\n    this.reportOnWay = false;",
};

exports.createTransformer = ({ inner, options, fault }) => {
  const before = guards[fault];
  if (!before) throw new Error("Unknown fault " + fault);
  const after = {
    started: "",
    sendAgain: "    const since = this.attempt(request);",
    reportAfterBlock: "report && this.reportUnderWay(true)",
    reportOnWayReset: "    this.closed = true;",
  }[fault];
  const marks = path.join(__dirname, fault + ".marks");
  const loaded = appRequire(inner);
  const transformer = (loaded.default ?? loaded).createTransformer(options);

  return {
    ...transformer,
    process(source, filename, context) {
      if (filename !== target) return transformer.process(source, filename, context);
      const parts = source.split(before);
      if (parts.length !== 2) throw new Error("Expected exactly one guard for " + fault);
      appendFileSync(marks, "Applied " + fault + "\n");
      const marker = '\nrequire("node:fs").appendFileSync(' + JSON.stringify(marks) + ', ' + JSON.stringify("Executed " + fault + "\n") + ');\n';
      return transformer.process(parts.join(after) + marker, filename, context);
    },
  };
};
