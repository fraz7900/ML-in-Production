const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");

const source = "projects/yaarian/services/backend/src/friends.ts";
const original = readFileSync(source, "utf8");
const condition = '  if ((!friendCallsEnabled && body.introPromptId === "voice_later") ||\n    (introHasPlaceholder';
if (original.split(condition).length !== 2) throw new Error("Expected exactly one condition to mutate");

for (const fault of [
  {
    name: "condition-omitted",
    replacement: "  if ((introHasPlaceholder",
    counts: "2 failed | 2 passed (4)",
    assertion: "expected 201 to be 400",
  },
  {
    name: "condition-always-on",
    replacement: '  if ((body.introPromptId === "voice_later") ||\n    (introHasPlaceholder',
    counts: "1 failed | 3 passed (4)",
    assertion: "expected 400 to be 201",
  },
]) {
  const marker = `planted_fault_loaded=${fault.name}`;
  const trace = `  if (body.introPromptId === "voice_later") process.stderr.write("${marker}\\n");\n`;
  try {
    writeFileSync(source, original.replace(condition, trace + fault.replacement));
    const result = spawnSync("npm", ["test", "-w", "@yaarian/backend", "--", "--no-fsModuleCache", "--maxWorkers=2",
      "src/voice-question-off.test.ts"], {
      cwd: "projects/yaarian",
      env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_dressfix_test" },
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    writeFileSync(`data/dress-fix/${fault.name}.log`, output);
    if (result.status !== 1 || ![marker, fault.counts, fault.assertion].every((part) => output.includes(part))) {
      throw new Error(`Unexpected result for ${fault.name}. See its log.`);
    }
    console.log(`${marker}; ${fault.counts}; ${fault.assertion}`);
  } finally {
    writeFileSync(source, original);
  }
}
