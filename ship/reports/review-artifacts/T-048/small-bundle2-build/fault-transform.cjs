const { readFileSync } = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const appRequire = createRequire(path.resolve(__dirname, "../../projects/yaarian/apps/mobile/package.json"));
const sourcePath = "projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts";
const target = path.resolve(__dirname, "../..", sourcePath);
const faults = {
  started: ["    if (this.closed) return 0;\n    this.older.delete(key);", "    this.older.delete(key);"],
  attempt: ["    const since = this.attempt(request);\n    if (this.closed) return;", "    const since = this.attempt(request);"],
  reset: ["    this.closed = true;\n", "    this.closed = true;\n    this.reportOnWay = false;\n"],
  refuse: ["if (onWay && this.reportOnWay)", "if (onWay && (this.closed || this.reportOnWay))"],
};

exports.createTransformer = ({ inner, options }) => {
  const mode = process.env.OUTBOX_FAULT;
  const loaded = appRequire(inner);
  const transformer = (loaded.default ?? loaded).createTransformer(options);
  return {
    ...transformer,
    process(source, filename, context) {
      if (filename !== target) return transformer.process(source, filename, context);
      if (mode === "main" || mode === "start") {
        source = readFileSync(path.join(__dirname, mode + "-safetyOutbox.ts"), "utf8");
      } else {
        const [before, after] = faults[mode];
        const parts = source.split(before);
        if (parts.length !== 2) throw new Error("Expected one target for " + mode);
        source = parts.join(after);
      }
      return transformer.process(source + '\nconsole.error(' + JSON.stringify("Loaded outbox " + mode) + ');', filename, context);
    },
  };
};
