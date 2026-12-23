/** Changes the scratch copy mutant/, runs tests there, and puts the files back. Argument: repair | missing | nocall */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BOX = "src/viewmodel/safetyOutbox.ts";
const changes = {
  // 681: Close reads only what belongs to the call that is closed; a report about another call goes to the box.
  repair: [
    [BOX, "  read(screen: ReportContext): void {\n", `  read(screen: ReportContext, callId: string | null = null): void {
    this.toBox((item) => {
      const about = item.request.kind === "report" ? item.request.report.callId : undefined;
      return item.screen === screen && about !== undefined && about !== callId;
    });
`],
    ["src/ui/CallLayer.tsx", 'outbox?.read("call");', 'outbox?.read("call", snapshot.callId);'],
  ],
  missing: [
    [BOX, " && item.request.report.messageId === request.report.messageId", " && (item.request.report.messageId === undefined || request.report.messageId === undefined || item.request.report.messageId === request.report.messageId)"],
  ],
  nocall: [["src/ui/ReportPanel.tsx", "...(target.callId === undefined ? {} : { callId: target.callId }),", ""]],
};

const originals = [];
try {
  for (const [file, from, to] of changes[process.argv[2]]) {
    const target = path.join(__dirname, "mutant", file);
    const original = fs.readFileSync(target, "utf8");
    if (original.split(from).length !== 2) throw new Error(`not found once: ${from}`);
    originals.push([target, original]);
    fs.writeFileSync(target, original.replace(from, () => to));
  }
  const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.cjs"), ...process.argv.slice(3)], {
    cwd: path.join(__dirname, "../../projects/yaarian"),
    encoding: "utf8",
    env: { ...process.env, COPY: "mutant" },
  });
  const reds = [...run.stderr.matchAll(/^\s+● (.*)$/gm)].map((hit) => hit[1]);
  console.log(`${process.argv[2]}: ${/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 500)}\n   ${[...new Set(reds)].join("\n   ")}`);
} finally {
  for (const [target, original] of originals) fs.writeFileSync(target, original);
}
