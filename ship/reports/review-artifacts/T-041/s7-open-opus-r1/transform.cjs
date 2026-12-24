// babel-jest of jest-expo with one fault put into one file (option `fault`). `baseController.ts` is read as the call controller
// of BASE_REF, so that friends' calls can be compared step by step. No tracked file is changed. (After round 1 of P2b.)
const { execFileSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const root = join(__dirname, "../../projects/yaarian");
const babelJest = require(require.resolve("babel-jest", { paths: [join(root, "node_modules/jest-expo")] }));
const BASE = `${process.env.BASE_REF ?? "a6dbe3f0"}:projects/yaarian/apps/mobile/src/calls/CallController.ts`;

function changed(source, filename, name) {
  if (filename.endsWith("/baseController.ts")) {
    const base = execFileSync("git", ["show", BASE], { cwd: root, encoding: "utf8" });
    return base.replace(/from "\.\//g, 'from "@app/src/calls/').replace(/from "\.\.\//g, 'from "@app/src/');
  }
  if (!name) return source;
  const fault = faults[name];
  if (!fault) throw new Error(`no fault ${name}`);
  const [file, from, to] = fault;
  if (!filename.endsWith(`apps/mobile/${file}`)) return source;
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit exactly once`);
  mkdirSync(join(__dirname, "applied"), { recursive: true });
  writeFileSync(join(__dirname, "applied", name), "");
  return source.replace(from, () => to);
}

module.exports = {
  createTransformer({ fault, ...options } = {}) {
    const inner = babelJest.default.createTransformer(options);
    return {
      ...inner,
      process: (source, filename, config) => inner.process(changed(source, filename, fault), filename, config),
      getCacheKey: (source, filename, config) => inner.getCacheKey(changed(source, filename, fault), filename, config),
    };
  },
};
