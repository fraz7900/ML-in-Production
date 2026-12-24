// Applies ONE deliberate fault (env S5E_FAULT) to the source text on its way into Jest. No product file is written.
const path = require("node:path");
const root = path.resolve(__dirname, "../../projects/yaarian");
const babelJest = require(require.resolve("babel-jest", { paths: [path.join(root, "node_modules/jest-expo")] }));
const { resolveBabelOptions } = require(path.join(root, "node_modules/jest-expo/src/resolveBabelOptions"));

const FAULTS = {
  // the runtime does not watch the controller: a call that ends unseen keeps its name
  unwatched: ["src/calls/callRuntime.ts", "const unwatchPeer = controller.subscribe((snapshot) => keepPeer(snapshot));", "const unwatchPeer = () => undefined;"],
  // close leaves the name in memory
  keptOnClose: ["src/calls/callRuntime.ts", "    keptPeer = null;\n    controller.destroy();", "    controller.destroy();"],
  // kept for whoever calls next
  anyPeer: ["src/viewmodel/peerLabel.ts", "kept !== null && kept.peerId === peerId ? kept : null", "kept"],
  // kept although the call screen is closed
  afterClose: ["src/viewmodel/peerLabel.ts", "if (!shown || peerId === null) return null;", "if (peerId === null) return kept;"],
  // the first name wins over a newer one
  oldName: ["src/viewmodel/peerLabel.ts", "if (found !== undefined) return { peerId, name: found };", "if (found !== undefined) return kept !== null && kept.peerId === peerId ? kept : { peerId, name: found };"],
  // 503 counts as a refusal
  serverErrorRefuses: ["src/viewmodel/block.ts", "error.status < 500", "error.status < 600"],
  // no answer counts as a refusal
  noAnswerRefuses: ["src/viewmodel/block.ts", "error.status >= 400 && ", ""],
  // a refusal is called unknown
  refusalUnknown: ["src/viewmodel/block.ts", "error instanceof ApiError && error.status >= 400 && error.status < 500 ? errorText(error.code) : BLOCK_FAILED_TEXT", "BLOCK_FAILED_TEXT"],
  // the controller path claims a stored block after a failure
  controllerLies: ["src/ui/ReportPanel.tsx", "(await block(request.accountId)) === \"failed\" && !applied(request, since)", "(await block(request.accountId)) === \"failed\" && false"],
  // the controller path keeps the doubt although block.applied came first
  controllerDoubts: ["src/ui/ReportPanel.tsx", "(await block(request.accountId)) === \"failed\" && !applied(request, since)", "(await block(request.accountId)) === \"failed\""],
  // a later proof removes the doubt without a word
  silentProof: ["src/ui/ReportPanel.tsx", "if (request.kind === \"block\") say(request, BLOCKED_TEXT);\n          else put(request.kind, NO_LINE);", "put(request.kind, NO_LINE);"],
  // a report's late proof says the block's word
  reportSaysBlocked: ["src/ui/ReportPanel.tsx", "if (request.kind === \"block\") say(request, BLOCKED_TEXT);\n          else put(request.kind, NO_LINE);", "say(request, BLOCKED_TEXT);"],
  // a failed report is called an unknown block
  reportUnknown: ["src/ui/ReportPanel.tsx", "request.kind === \"block\" ? blockFailureText(error) : reportText", "blockFailureText(error)"],
};

module.exports = {
  createTransformer: () => {
    const inner = babelJest.createTransformer(resolveBabelOptions(process.cwd()));
    const name = process.env.S5E_FAULT;
    const fault = FAULTS[name];
    if (fault === undefined) throw new Error(`unknown fault ${name}`);
    const change = (text, file) => {
      if (!file.endsWith(`/apps/mobile/${fault[0]}`)) return text;
      if (text.split(fault[1]).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      return text.replace(fault[1], () => fault[2]);
    };
    return {
      canInstrument: inner.canInstrument,
      getCacheKey: (text, file, options) => `${inner.getCacheKey(text, file, options)}${name}`,
      process: (text, file, options) => inner.process(change(text, file), file, options),
    };
  },
  FAULTS,
};
