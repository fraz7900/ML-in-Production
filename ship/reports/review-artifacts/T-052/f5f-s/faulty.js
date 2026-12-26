// Review only: babel-jest with a fault put into the source in memory; a mark in marks.txt proves it was loaded. The file on disk is never changed.
const { createRequire } = require("node:module");
const { appendFileSync, readFileSync } = require("node:fs");
const BASE = ["SignedInApp.tsx", "screens/ProfileScreen.tsx", "ui/ReportPanel.tsx", "viewmodel/askedRequests.ts", "viewmodel/safetyOutbox.ts"];
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    if (fault !== "none" && fault !== "base" &&FAULTS[fault] === undefined) throw new Error(`no such fault: ${fault}`);
    const mine = (file) => [FAULTS[fault] ?? []].flat().filter((one) => file.endsWith(`/apps/mobile/src/${one.file}`));
    const old = (file) => fault === "base" && file.endsWith("/apps/mobile/src/SignedInApp.tsx") ? "SignedInApp.tsx" : fault === "base" && file.endsWith("/apps/mobile/src/viewmodel/safetyOutbox.ts") ? "viewmodel/safetyOutbox.ts" : undefined;
    const change = (source, file) => {
      if(fault==="base" && file.endsWith("/apps/mobile/src/SignedInApp.tsx"))
        return readFileSync(path.join(__dirname,"base.tsx"),"utf8")+'\nrequire("node:fs").appendFileSync('+JSON.stringify(path.join(__dirname,"marks.txt"))+', "executed base\\n");\n';
      return plant(source,file);
    };
    const plant = (source, file) =>
      mine(file).reduce((text, one) => {
        const parts = text.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places in ${one.file}`);
        appendFileSync(path.join(__dirname, "marks.txt"), `fault ${fault} put in ${one.file}\n`);
        return parts.join(one.to) + '\nrequire("node:fs").appendFileSync(' + JSON.stringify(path.join(__dirname, "marks.txt")) + ', "executed ' + fault + '\\n");\n';
      }, source);
    return {
      canInstrument: false,
      getCacheKey: (source, file, rest) => real.getCacheKey(source, file, { ...rest, configString: `f5b-o ${fault}` }),
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
