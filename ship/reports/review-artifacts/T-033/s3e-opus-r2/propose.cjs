/** Writes the proposed small repairs into the scratch copy fixed/ (never into the reviewed folder). */
const fs = require("node:fs");
const path = require("node:path");

const edits = [
  // 621: a failure that stands on a screen goes to the session's box when that screen goes away.
  ["src/ui/ReportPanel.tsx", "  const failed = useRef<string | null>(null);\n  const say = (text: string, failure: SafetyRequest | null = null) => {\n    failed.current = failure === null ? null : keyOf(failure);\n",
    "  const failed = useRef<{ request: SafetyRequest; since: number; name: string | null } | null>(null);\n  const say = (text: string, failure: SafetyRequest | null = null, since = 0) => {\n    failed.current = failure === null ? null : { request: failure, since, name };\n"],
  ["src/ui/ReportPanel.tsx", "        if (failed.current === keyOf(request)) {", "        if (failed.current !== null && keyOf(failed.current.request) === keyOf(request)) {"],
  ["src/ui/ReportPanel.tsx", "  /** A request that failed where this panel can no longer say so goes to the session's box. */\n",
    "  /** The screen goes away, whoever took it away: what it was still saying goes to the session's box. A call keeps its own block. */\n  useEffect(\n    () => () => {\n      const last = failed.current;\n      if (last !== null && !(onCall && last.request.kind === \"block\")) outbox?.keep(last.request, last.name, last.since);\n    },\n    [outbox, onCall],\n  );\n\n  /** A request that failed where this panel can no longer say so goes to the session's box. */\n"],
  ["src/ui/ReportPanel.tsx", "  const shownFor = useShownFor(target.accountId);\n", "  const shownFor = useShownFor(target.accountId);\n  const onCall = blockFailureSeen !== undefined;\n"],
  ["src/ui/ReportPanel.tsx", "errorText(\"internal\"), request);\n", "errorText(\"internal\"), request, since);\n"],
  ["src/ui/ReportPanel.tsx", "      say(BLOCK_FAILED_TEXT, request);\n", "      say(BLOCK_FAILED_TEXT, request, since);\n"],
  // 622: the server's own word came before the error: this is a success on the screen too.
  ["src/ui/ReportPanel.tsx", "    if ((await block(request.accountId)) === \"failed\") {\n", "    if ((await block(request.accountId)) === \"failed\" && outbox?.deliveredAfter(keyOf(request), since) !== true) {\n"],
  ["src/viewmodel/safetyOutbox.ts", "  private deliveredAfter(", "  deliveredAfter("],
  // 624: another person's call gets its own controls.
  ["src/ui/CallLayer.tsx", "      <SafetyPanel\n        api={api}\n", "      <SafetyPanel\n        key={model.peerId}\n        api={api}\n"],
];

for (const [file, from, to] of edits) {
  const target = path.join(__dirname, "fixed", file);
  const original = fs.readFileSync(target, "utf8");
  if (original.split(from).length !== 2) throw new Error(`not found once in ${file}: ${from}`);
  fs.writeFileSync(target, original.replace(from, () => to));
}
console.log(`${edits.length} edits`);
