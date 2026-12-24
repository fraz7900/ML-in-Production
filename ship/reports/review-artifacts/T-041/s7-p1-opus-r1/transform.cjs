// babel-jest of jest-expo with one fault put into one file (FAULT), and, with BASE_TEST=1, unknownFields.test.ts as it was
// at 467b360b. Each run has its own cache folder.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const root = join(__dirname, "../../projects/yaarian");
const babelJest = require(require.resolve("babel-jest", { paths: [join(root, "node_modules/jest-expo")] }));

function changed(source, filename) {
  if (process.env.BASE_TEST === "1" && filename.endsWith("__tests__/unknownFields.test.ts")) {
    process.stderr.write("BASE TEST USED\n");
    return readFileSync(join(__dirname, "unknownFields.base.txt"), "utf8");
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
