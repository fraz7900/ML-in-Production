import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const source = here("../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts");
const anchor = "    const deleted = deletedRows.rowCount ?? 0;";
const original = readFileSync(source, "utf8");
if (original.split(anchor).length !== 2) throw new Error("Missing or ambiguous chat-step anchor");

for (const [id, fields] of [
  ["n2", "evidence_text = NULL, evidence_sent_at = NULL"],
  ["time-only", "evidence_sent_at = NULL"],
]) {
  const marker = here(`./${id}.loaded`);
  const proof = `${id} loaded at ${new Date().toISOString()}\n`;
  // The time-only counterfactual must reach the assertion instead of failing the table check.
  // Every case owns a disposable schema, so this relaxation goes away with the fixture.
  const relaxCheck = id === "time-only"
    ? '    await db.query("ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_evidence_check");\n'
    : "";
  const mutation = `${relaxCheck}    await db.query("UPDATE reports SET ${fields} WHERE message_id = ANY($1)",
      [deletedRows.rows.map((row) => row.id)]);
${anchor}`;
  writeFileSync(marker, "");
  let run;
  try {
    writeFileSync(source, original.replace(anchor, () => mutation)
      + '\nimport { writeFileSync as f7eMark } from "node:fs";\n'
      + `f7eMark(${JSON.stringify(marker)}, ${JSON.stringify(proof)});\n`);
    run = spawnSync("bash", [here("./check.sh"), "test", "src/safety/erase/f7-story.test.ts", "-t", "F7 case 1:"],
      { encoding: "utf8" });
  } finally {
    writeFileSync(source, original);
  }
  const output = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./${id}.log`), output);
  if (run.status !== 1 || readFileSync(marker, "utf8") !== proof
    || !/Tests\s+10 failed \| 2 passed \| 6 skipped/.test(output)
    || output.split("if (hours === 73) expect(await evidence(73 - 47))").length !== 11
    || readFileSync(source, "utf8") !== original) {
    console.error(output);
    throw new Error(`Missing fault proof for ${id}`, { cause: run.error });
  }
  console.log(`${id}: module loaded, all ten permanent-end variants failed at the 73-hour evidence assertion, source restored`);
}
