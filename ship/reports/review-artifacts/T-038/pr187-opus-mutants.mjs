// Runs migration-loader.test.ts in the scratch copy against one mutant of migrate() at a time. The copy is restored at the end.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./w/projects/yaarian/services/backend/", import.meta.url));
const db = root + "src/db.ts";
const src = readFileSync(db, "utf8");
const LOCK = `      await db.query("SELECT pg_advisory_xact_lock(786195022)");\n`;
const CHECK = "    if (!/^\\d{3}_[a-z_]+\\.sql$/.test(file)) throw new Error(`invalid migration file name: ${file}`);\n";
const DUP = "    if (previous?.slice(0, 3) === file.slice(0, 3)) throw new Error(`duplicate migration number: ${previous} and ${file}`);\n";
const READ = "(await readdir(directory)).sort();";
const HEAD = "  for (const file of await migrationFiles(directory)) {\n    await transact(pool, async (db) => {\n";
const TAIL = "    }, { statementTimeoutMs: 60_000 });\n  }\n}\n";
const SEEN = `      if (await one(db, "SELECT 1 FROM schema_migrations WHERE filename = $1", [file])) return;\n`;
const RUN = `      await db.query(await readFile(new URL(file, directory), "utf8"));\n`;
const REC = `      await db.query("INSERT INTO schema_migrations VALUES ($1)", [file]);\n`;
const CREATE = `  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");\n`;
const M = {
  "control (no change)": [],
  "bad names skipped again": [[CHECK, ""], [READ, "(await readdir(directory)).filter((n) => /^\\d{3}_[a-z_]+\\.sql$/.test(n)).sort();"]],
  "dot-files ignored": [[READ, "(await readdir(directory)).filter((n) => !n.startsWith('.')).sort();"]],
  "duplicate numbers allowed": [[DUP, ""]],
  "database touched before the name check": [[HEAD, CREATE + HEAD]],
  "one transaction for all files": [
    [HEAD, "  const all = await migrationFiles(directory);\n  await transact(pool, async (db) => {\n    for (const file of all) {\n"],
    [SEEN, SEEN.replace("return;", "continue;")], [TAIL, "    }\n  }, { statementTimeoutMs: 60_000 });\n}\n"]],
  "no advisory lock": [[LOCK, ""]],
  "applied check outside the lock": [
    [HEAD, `  const names = await migrationFiles(directory);\n${CREATE}  const done = new Set((await pool.query("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename));\n`
      + HEAD.replace("await migrationFiles(directory)", "names")],
    [SEEN, "      if (done.has(file)) return;\n"]],
  "failure skipped, later files tried": [[TAIL, "    }, { statementTimeoutMs: 60_000 }).catch(() => undefined);\n  }\n}\n"]],
  "failing file half kept": [[RUN, `      try {\n  ${RUN}      } catch (error) {\n        if (file.includes("second")) await pool.query("CREATE TABLE second (n int)");\n        throw error;\n      }\n`]],
  "default statement limit": [[TAIL, "    });\n  }\n}\n"]],
  "file recorded outside its transaction": [[REC, ""],
    [TAIL, `    }, { statementTimeoutMs: 60_000 });\n    await pool.query("INSERT INTO schema_migrations VALUES ($1) ON CONFLICT DO NOTHING", [file]);\n  }\n}\n`]],
};
const only = process.argv[2];
try {
  for (const [name, edits] of Object.entries(M)) {
    if (only && !name.includes(only)) continue;
    let out = src;
    for (const [from, to] of edits) {
      if (!out.includes(from)) throw new Error(`mutant does not apply: ${name}: ${from}`);
      out = out.replace(from, () => to);
    }
    writeFileSync(db, out);
    const filter = process.argv[3]; // optional: run only the tests whose name matches
    const bail = filter ? ["-t", filter] : name.startsWith("control") ? [] : ["--bail=1"];
    const r = spawnSync(root + "../../node_modules/.bin/vitest", ["run", "src/migration-loader.test.ts", ...bail], { cwd: root, encoding: "utf8" });
    const text = (r.stdout + r.stderr).replace(/\u001b\[[0-9;]*m/g, "");
    const failed = [...text.matchAll(/^\s*FAIL\s+.*? > (.*)$/gm)].map((m) => m[1].split(" > ").pop());
    const detail = text.match(/^\w*Error: .*$/m)?.[0] ?? text.match(/Tests .*$/m)?.[0] ?? "";
    console.log(`${r.status === 0 ? "GREEN " : "KILLED"} | ${name} | ${[...new Set(failed)].join("; ")} | ${detail}`);
  }
} finally {
  writeFileSync(db, src);
}
