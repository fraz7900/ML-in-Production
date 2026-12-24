// babel-jest of jest-expo with one fault put into one file (FAULT). `probes/baseController.ts` is read as the call controller
// of 788df73f (before both slices), so that friends' calls can be compared step by step. No tracked file is changed.
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const root = join(__dirname, "../../projects/yaarian");
const babelJest = require(require.resolve("babel-jest", { paths: [join(root, "node_modules/jest-expo")] }));
const BASE = "788df73f:projects/yaarian/apps/mobile/src/calls/CallController.ts";

function changed(source, filename) {
  if (filename.endsWith("probes/baseController.ts")) {
    const base = execFileSync("git", ["show", BASE], { cwd: root, encoding: "utf8" });
    return base.replace(/from "\.\//g, 'from "@app/src/calls/').replace(/from "\.\.\//g, 'from "@app/src/');
  }
  const name = process.env.FAULT;
  if (!name) return source;
  const fault = faults[name];
  if (!fault) throw new Error(`no fault ${name}`);
  const [file, from, to] = fault;
  if (!filename.endsWith(`apps/mobile/${file}`)) return source;
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit exactly once`);
  process.stderr.write(`FAULT APPLIED ${name}\n`);
  return source.replace(from, () => to);
}

module.exports = {
  createTransformer(options) {
    const inner = babelJest.default.createTransformer(options);
    return {
      ...inner,
      process: (source, filename, config) => inner.process(changed(source, filename), filename, config),
      getCacheKey: (source, filename, config) => inner.getCacheKey(changed(source, filename), filename, config),
    };
  },
};
