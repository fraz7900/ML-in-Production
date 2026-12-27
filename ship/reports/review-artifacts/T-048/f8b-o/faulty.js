// Review only (F8b/F9, O): babel-jest with a fault, or an older version of the product files, put in while loading.
// marks.txt proves that it was put in and that it ran. No file of the app is changed on disk.
const { createRequire } = require("node:module");
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");
const marks = path.join(__dirname, "marks.txt");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    const old = fault === "base964" || fault === "f8";
    if (fault !== "none" && !old && FAULTS[fault] === undefined) throw new Error(`no such fault: ${fault}`);
    const ran = `\nrequire("node:fs").appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(`ran ${fault}\n`)});\n`;
    const change = (source, file) => {
      const at = file.indexOf("/apps/mobile/src/");
      if (at < 0) return source;
      const name = file.slice(at + "/apps/mobile/src/".length);
      if (old) {
        const other = path.join(__dirname, "versions", fault, name);
        if (!existsSync(other)) return source;
        appendFileSync(marks, `put ${fault} in ${name}\n`);
        return readFileSync(other, "utf8") + ran;
      }
      const mine = [FAULTS[fault] ?? []].flat().filter((one) => name === one.file);
      if (mine.length === 0) return source;
      const text = mine.reduce((so, one) => {
        const parts = so.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places in ${one.file}`);
        appendFileSync(marks, `put ${fault} in ${one.file}\n`);
        return parts.join(one.to);
      }, source);
      return text + ran;
    };
    return { ...real, process: (source, file, rest) => real.process(change(source, file), file, rest) };
  },
};
