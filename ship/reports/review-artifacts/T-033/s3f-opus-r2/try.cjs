/**
 * Changes the scratch copy mutant/ one breakage (or repair) at a time, runs tests there and puts the files back.
 * node try.cjs <names, comma separated | all> <jest arguments...>
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const PANEL = "src/ui/ReportPanel.tsx";
const BOX = "src/viewmodel/safetyOutbox.ts";
const KIT = "src/ui/kit.tsx";
const API = "src/api/client.ts";
const round2 = {
  r2noNewest: [[PANEL, "if (attempt === reportAttempts.current && latest", "if (latest"]],
  r2noEmpty: [[PANEL, "if (attempt === reportAttempts.current && latest.current.report.text === null) {", "if (attempt === reportAttempts.current) {"]],
  r2noForm: [[PANEL, "if (shownFor(personOf(request))) after?.();", ""]],
  r2toBox: [[PANEL, "          say(request, done);\n", "          outbox?.sent(request); say(request, done);\n"]],
  r2keepRun: [[PANEL, "    attempting(request.kind);\n", ""]],
  r2keepPeer: [[PANEL, "    attempting(\"block\");\n", ""]],
  r2emptiesBoth: [[PANEL, "=> put(kind, NO_LINE);", "=> { void kind; put(\"block\", NO_LINE); put(\"report\", NO_LINE); };"]],
  r2notSilent: [[KIT, ", text === null && styles.silent]", "]"]],
  r2silentAlways: [[KIT, "text === null && styles.silent", "styles.silent"]],
};
const breakages = {
  staleState: [[PANEL, "latest.current = { ...latest.current, [kind]: line };", "latest.current = { ...lines, [kind]: line };"]],
  clearsBoth: [[PANEL, "put(request.kind, NO_LINE); // it", "put(\"block\", NO_LINE); put(\"report\", NO_LINE); // it"]],
  clearsAnyOfKind: [[PANEL, "if (latest.current[request.kind].failed === keyOf(request)) {", "if (latest.current[request.kind].failed !== null) {"]],
  oneLine: [[PANEL, "put(request.kind, { text, failed:", "put(\"report\", { text, failed:"]],
  order: [[PANEL, "<Notice text={lines.block.text} live />\n      <Notice text={lines.report.text} live />", "<Notice text={lines.report.text} live />\n      <Notice text={lines.block.text} live />"]],
  announceAlways: [[PANEL, "if (changed && Platform", "if (Platform"]],
  announceGone: [[PANEL, " && shownFor(personOf(request))) AccessibilityInfo", ") AccessibilityInfo"]],
  announceNever: [[PANEL, "AccessibilityInfo.announceForAccessibility(text);", "void 0;"]],
  notLive: [[PANEL, "<Notice text={lines.report.text} live />", "<Notice text={lines.report.text} />"]],
  ignoredBlock: [[PANEL, "if (accepted && request.kind === \"report\") return;", "if (accepted) return;"]],
  panel601: [[PANEL, "if (accepted && request.kind === \"report\") return;", ""]],
  box601: [[BOX, "return request.kind === \"block\" ? this.sent(request, true) : undefined;", "return this.sent(request, true);"]],
  box601block: [[BOX, "return request.kind === \"block\" ? this.sent(request, true) : undefined;", "return undefined;"]],
  retry602: [[BOX, "this.started(request, { replacesOlder: false })", "this.started(request)"]],
  never642: [[BOX, "{ replacesOlder = true }", "{ replacesOlder = false }"]],
  missing683: [[BOX, " && item.request.report.messageId === request.report.messageId", " && (item.request.report.messageId === undefined || request.report.messageId === undefined || item.request.report.messageId === request.report.messageId)"]],
  limit562: [[API, "response.status === HTTP_UNAUTHORIZED ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS) : await readJson(response)", "await readJson(response)"]],
  code562: [[API, "if (body === NO_BODY_IN_TIME) throw new ApiError(\"network\", 0);", ""]],
};
const repairs = {
  // 701: an ignored refusal says the confirmation where this panel's line says nothing; no success is announced again.
  repair701: [[PANEL, "if (accepted && request.kind === \"report\") return;", "if (accepted && request.kind === \"report\") {\n        if (latest.current.report.text === null) say(request, done);\n        return;\n      }"]],
  // 702: a new attempt empties its own line, so that the same text is new again.
  repairBoth: [],
  repair702: [
    [PANEL, "const since = outbox?.started(request) ?? 0;\n    try {", "const since = outbox?.started(request) ?? 0;\n    put(request.kind, NO_LINE);\n    try {"],
    [PANEL, "const since = outbox?.started(request) ?? 0;\n    if ((await", "const since = outbox?.started(request) ?? 0;\n    put(\"block\", NO_LINE);\n    if ((await"],
  ],
};
repairs.repairBoth = [...repairs.repair701, ...repairs.repair702];
const known = { ...breakages, ...repairs, ...round2 };
const names = process.argv[2] === "round2" ? Object.keys(round2) : process.argv[2] === "all" ? Object.keys(breakages) : process.argv[2].split(",");
const root = process.env.INTO ?? "mutant";

for (const name of names) {
  const originals = [];
  try {
    for (const [file, from, to] of known[name]) {
      const target = path.join(__dirname, root, file);
      const original = fs.readFileSync(target, "utf8");
      if (original.split(from).length !== 2) throw new Error(`${name}: not found once: ${from}`);
      originals.push([target, original]);
      fs.writeFileSync(target, original.replace(from, () => to));
    }
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=1", "-c", path.join(__dirname, "jest.cjs"), ...process.argv.slice(3)], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
      env: { ...process.env, COPY: root },
    });
    const reds = [...new Set([...run.stderr.matchAll(/^\s+● (.*)$/gm)].map((hit) => hit[1]))];
    console.log(`${name}: ${/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 500)}\n   ${reds.join("\n   ")}`);
  } finally {
    // Newest first, so that a file changed twice ends as it began.
    for (const [target, original] of originals.reverse()) fs.writeFileSync(target, original);
  }
}
