// T-052 F7e delta review (O): node data/f7e-o/faults.mjs ID...  One fault at a time in chat-step.ts, put back in a `finally`.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const path = here("../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts");
const anchor = "    const deleted = deletedRows.rowCount ?? 0;";
const FAULTS = {
  // Used fault of F-T-052-873: both columns emptied.
  n2: "UPDATE reports SET evidence_text = NULL, evidence_sent_at = NULL WHERE message_id = ANY($1)",
  // Own: another text, nothing empty.
  text: "UPDATE reports SET evidence_text = 'erased' WHERE message_id = ANY($1)",
  // Own: only the copy of L's message, which only D's report holds. Red in the two block cases alone.
  dtext: "UPDATE reports SET evidence_text = evidence_text || ' ' WHERE message_id = ANY($1) AND evidence_text = 'Can I ask a question?'",
  // Own: the time one microsecond later.
  time: "UPDATE reports SET evidence_sent_at = evidence_sent_at + interval '1 microsecond' WHERE message_id = ANY($1)",
  // Own: the report row itself is gone.
  row: "DELETE FROM reports WHERE message_id = ANY($1)",
};

for (const id of process.argv.slice(2)) {
  const original = readFileSync(path, "utf8");
  if (!FAULTS[id] || original.split(anchor).length !== 2) throw new Error(`${id}: no such fault or anchor`);
  const changed = original.split(anchor).join(`    await db.query(${JSON.stringify(FAULTS[id])},
      [deletedRows.rows.map((row) => row.id)]);
${anchor}`);
  const marks = here("./marks.txt");
  const proof = `${id} ran at ${new Date().toISOString()}\n`;
  let run;
  try {
    // Written by the changed module when it RUNS.
    writeFileSync(path, `${changed}\nimport { appendFileSync as f7eoMark } from "node:fs";\nf7eoMark(${JSON.stringify(marks)}, ${JSON.stringify(proof)});\n`);
    run = spawnSync("bash", [here("./check.sh"), "test", "src/safety/erase/f7-story", "-t", "F7 case 1:"], { encoding: "utf8" });
  } finally {
    writeFileSync(path, original);
  }
  const out = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./fault-${id}.log`), out);
  const loaded = readFileSync(marks, "utf8").includes(proof);
  const clean = spawnSync("git", ["diff", "--quiet", "HEAD"]).status === 0;
  const red = [...new Set([...out.matchAll(/FAIL\s+(\S+) > (.*)/g)].map((m) => m[2].slice(0, 110)))];
  // The line of the test at which each failure stopped.
  const at = [...new Set([...out.matchAll(/f7-story\.test\.ts:(\d+):\d+/g)].map((m) => m[1]))];
  const totals = /Tests\s+(.*)/.exec(out)?.[1] ?? `no result, exit ${run.status}`;
  const line = `${id}: ${!loaded ? "VOID" : red.length ? "RED" : "GREEN"} restored=${clean} ${totals} | lines ${at.join(",")}\n${red.map((r) => `    ${r}\n`).join("")}`;
  appendFileSync(here("./faults-result.txt"), line);
  console.log(line);
}
