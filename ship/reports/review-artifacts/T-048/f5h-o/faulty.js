// Review only: babel-jest with a fault, or an older version of the three product files, put in while loading.
// marks.txt proves that it was put in and that it ran. No file of the app is changed on disk.
const { createRequire } = require("node:module");
const { appendFileSync, readFileSync } = require("node:fs");
const path = require("node:path");
const FILES = ["SignedInApp.tsx", "ui/ReportPanel.tsx", "viewmodel/safetyOutbox.ts"];
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");
const marks = path.join(__dirname, "marks.txt");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    const old = fault === "base998" || fault === "basebc7" || fault === "base5a7" || fault === "base637" || fault === "based8b";
    if (fault !== "none" && !old && FAULTS[fault] === undefined) throw new Error(`no such fault: ${fault}`);
    const ran = `\nrequire("node:fs").appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(`ran ${fault}\n`)});\n`;
    const change = (source, file) => {
      if (old) {
        const name = FILES.find((one) => file.endsWith(`/apps/mobile/src/${one}`));
        if (name === undefined) return source;
        appendFileSync(marks, `put ${fault} in ${name}\n`);
        return readFileSync(path.join(__dirname, fault, name), "utf8") + ran;
      }
      const mine = [FAULTS[fault] ?? []].flat().filter((one) => file.endsWith(`/apps/mobile/src/${one.file}`));
      if (mine.length === 0) return source;
      const text = mine.reduce((so, one) => {
        const parts = so.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places in ${one.file}`);
        appendFileSync(marks, `put ${fault} in ${one.file}\n`);
        return parts.join(one.to);
      }, source);
      return text + ran;
    };
    return {
      canInstrument: false,
      getCacheKey: (source, file, rest) => real.getCacheKey(source, file, { ...rest, configString: `f5f-o ${fault}` }),
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
