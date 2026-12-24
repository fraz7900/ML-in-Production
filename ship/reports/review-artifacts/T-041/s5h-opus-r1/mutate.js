// babel-jest of the app, with one planted fault made while the file is loaded.
const crypto = require("node:crypto");
const SAY = 'if (request.kind === "block" && blockFailureSeen === undefined) say(request, BLOCKED_TEXT);';
const FAULTS = {
  callSpeaks: ["src/ui/ReportPanel.tsx", SAY, 'if (request.kind === "block") say(request, BLOCKED_TEXT);'],
  reportSaysBlocked: ["src/ui/ReportPanel.tsx", SAY, "if (blockFailureSeen === undefined) say(request, BLOCKED_TEXT);"],
  chatSilent: ["src/ui/ReportPanel.tsx", SAY, "if (false) say(request, BLOCKED_TEXT);"],
  controllerSilent: ["src/ui/ReportPanel.tsx", SAY,
    'if (request.kind === "block" && blockFailureSeen === undefined && blockPeer === undefined) say(request, BLOCKED_TEXT);'],
  doubtStays: ["src/ui/ReportPanel.tsx", "else put(request.kind, NO_LINE);\n        }", "}"],
  keptOnClose: ["src/calls/callRuntime.ts", "    keptPeer = null;\n", ""],
};
const chosen = process.env.S5E_FAULT;
module.exports = {
  createTransformer({ babel, options }) {
    const loaded = require(babel);
    const inner = (loaded.default || loaded).createTransformer(options);
    const change = (code, file) => {
      if (!chosen) return code;
      const [name, from, to] = FAULTS[chosen];
      if (!file.endsWith(`/apps/mobile/${name}`)) return code;
      if (code.split(from).length !== 2) throw new Error(`fault ${chosen} does not match exactly once`);
      return code.replace(from, () => to);
    };
    return {
      ...inner,
      canInstrument: false,
      process: (code, file, rest) => inner.process(change(code, file), file, rest),
      getCacheKey: (code, file, rest) =>
        crypto.createHash("sha1").update(`${chosen}:${inner.getCacheKey(change(code, file), file, rest)}`).digest("hex"),
    };
  },
};
