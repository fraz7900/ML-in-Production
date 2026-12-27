// T-052 F7d delta review (O): node data/f7d-o/faults.mjs [--older] ID...  One fault at a time in the real source, put back in a `finally`.
// n1 and n2 are my own. l and i halve the used fault r2 (one column each); o2 and r4 repeat the two used faults of F-T-052-872.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const source = (file) => here(`../../projects/yaarian/services/backend/src/${file}`);
const F7 = ["src/safety/erase/f7-story", "src/safety/erase/f7-clock"];
const CASE1 = ["src/safety/erase/f7-story", "-t", "case 1: [LD] blocks"];
const CASE7 = ["src/safety/erase/f7-clock", "-t", "a chat that cannot be erased"];
const STOP = [`          mark = { ended: candidate.ended, id: candidate.id };
          break;
        }
      }`, `          return;
        }
      }`];
const NEWEST = ["       ORDER BY ${ended} ASC, f.id ASC\n       LIMIT $1`,", "       ORDER BY ${ended} DESC, f.id DESC\n       LIMIT $1`,"];

const FAULTS = {
  // An old message can still be reported after a suspension of more than 48 hours: the wrong one of the two definitions.
  n1: { file: "safety/routes.ts", tests: F7, edits: [
    ['import { endedAtSql, eraseLineSql }', 'import { endedAtSql, endedForGoodAtSql, eraseLineSql }'],
    ['const msgEnded = endedAtSql("f", "$2");', 'const msgEnded = endedForGoodAtSql("f");'],
  ] },
  // The erasing of a message also empties the copy that a report of it has kept.
  n2: { file: "safety/erase/chat-step.ts", tests: F7,
    older: ["chat-step.test", "f6b-hold", "f6d-guards", "reports-by-line"].map((name) => `src/safety/erase/${name}`), edits: [
      ["    const deleted = deletedRows.rowCount ?? 0;", `    await db.query("UPDATE reports SET evidence_text = NULL, evidence_sent_at = NULL WHERE message_id = ANY($1)",
      [deletedRows.rows.map((row) => row.id)]);
    const deleted = deletedRows.rowCount ?? 0;`],
    ] },
  l: { file: "safety/erase/chat-step.ts", tests: CASE1, edits: [["           opener_language = NULL,\n", ""]] },
  i: { file: "safety/erase/chat-step.ts", tests: CASE1, edits: [["           opener_interest = NULL,\n", ""]] },
  o2: { file: "safety/erase/loop.ts", tests: CASE7, edits: [STOP] },
  r4: { file: "safety/erase/loop.ts", tests: CASE7, edits: [NEWEST, STOP] },
};

const args = process.argv.slice(2);
const older = args[0] === "--older";
const probe = args[0] === "--probe";
const how = older ? "-older" : probe ? "-probe" : "";
for (const id of how ? args.slice(1) : args) {
  const fault = FAULTS[id];
  const path = source(fault.file);
  const original = readFileSync(path, "utf8");
  let changed = original;
  for (const [from, to] of fault.edits) {
    if (changed.split(from).length !== 2) throw new Error(`${id}: anchor found ${changed.split(from).length - 1} times`);
    changed = changed.split(from).join(to);
  }
  const marks = here("./marks.txt");
  const proof = `${id} ran at ${new Date().toISOString()}\n`;
  let run;
  try {
    // Written by the changed module when it RUNS.
    writeFileSync(path, `${changed}\nimport { appendFileSync as f7doMark } from "node:fs";\nf7doMark(${JSON.stringify(marks)}, ${JSON.stringify(proof)});\n`);
    run = spawnSync("bash", [here("./check.sh"), ...(probe ? ["probe"] : ["test", ...(older ? fault.older : fault.tests)])], { encoding: "utf8" });
  } finally {
    writeFileSync(path, original);
  }
  const out = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./fault-${id}${how}.log`), out);
  const loaded = readFileSync(marks, "utf8").includes(proof);
  const clean = spawnSync("git", ["diff", "--quiet", "HEAD"]).status === 0;
  const red = [...new Set([...out.matchAll(/FAIL\s+(\S+) > (.*)/g)].map((m) => `${m[1].split("/").at(-1)} > ${m[2].slice(0, 130)}`))];
  const why = [...new Set([...out.matchAll(/^(?:AssertionError|Error|TypeError): .*/gm)].map((m) => m[0].slice(0, 220)))];
  const totals = /Tests\s+(.*)/.exec(out)?.[1] ?? `no result, exit ${run.status}`;
  const line = `${id}${how}:${!loaded ? "VOID" : red.length ? "RED" : "GREEN"} restored=${clean} ${totals}\n${[...red, ...why].map((r) => `    ${r}\n`).join("")}`;
  appendFileSync(here("./faults-result.txt"), line);
  console.log(line);
}
