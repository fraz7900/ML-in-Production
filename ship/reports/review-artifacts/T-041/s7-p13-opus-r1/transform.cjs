// babel-jest of jest-expo with one fault (FAULT) put into one file while jest reads it. No tracked file is changed.
const { join } = require("node:path");

const faults = require("./faults.cjs");

const root = join(__dirname, "../../projects/yaarian");
const babelJest = require(require.resolve("babel-jest", { paths: [join(root, "node_modules/jest-expo")] }));

function changed(source, filename, name) {
  if (!name) return source;
  const fault = faults[name];
  if (!fault) throw new Error(`no fault ${name}`);
  const [file, from, to] = fault;
  if (!filename.endsWith(`apps/mobile/src/${file}`)) return source;
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit exactly once`);
  process.stderr.write(`FAULT APPLIED ${name}\n`);
  return source.replace(from, () => to);
}

module.exports = {
  createTransformer({ fault = "", ...options } = {}) {
    const inner = babelJest.default.createTransformer(options);
    return {
      ...inner,
      process: (source, filename, config) => inner.process(changed(source, filename, fault), filename, config),
      getCacheKey: (source, filename, config) => inner.getCacheKey(changed(source, filename, fault), filename, config),
    };
  },
};
