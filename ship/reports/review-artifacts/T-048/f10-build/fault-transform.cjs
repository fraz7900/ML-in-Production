const { appendFileSync } = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const appRequire = createRequire(path.resolve(__dirname, "../../projects/yaarian/apps/mobile/package.json"));
const faults = require("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/f8b-o/faults.js");

exports.createTransformer = ({ inner, options, fault }) => {
  const mutation = faults[fault];
  if (mutation === undefined) throw new Error(`Unknown fault ${fault}`);
  const marks = path.join(__dirname, `${fault}.marks`);
  const loaded = appRequire(inner);
  const transformer = (loaded.default ?? loaded).createTransformer(options);
  const target = path.resolve(__dirname, "../../projects/yaarian/apps/mobile/src", mutation.file);

  return {
    ...transformer,
    process(source, filename, context) {
      if (filename !== target) return transformer.process(source, filename, context);
      const parts = source.split(mutation.from);
      if (parts.length !== 2) throw new Error(`Expected one replacement for ${fault}; found ${parts.length - 1}`);
      appendFileSync(marks, `Applied ${fault} to ${mutation.file}\n`);
      const marker = `\nrequire("node:fs").appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(`Executed ${fault}\n`)});\n`;
      return transformer.process(parts.join(mutation.to) + marker, filename, context);
    },
  };
};
