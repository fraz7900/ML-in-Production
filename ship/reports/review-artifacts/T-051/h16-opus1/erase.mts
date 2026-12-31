// Reviewer O: the real `erase check` (src/safety/erase/main.ts) in each state of the line, its real answer given to the
// real `erasing` function of look.sh, at the head and at the base. Run from services/backend: node --import tsx <this file>.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const backend = `${root}/projects/yaarian/services/backend`;
const scratch = `${root}/data/h16-review`;
const { isolatedDatabase } = await import(`${backend}/src/test-db.ts`);
const { advanceLine } = await import(`${backend}/src/safety/erase/line.ts`);

const LOOK = "projects/yaarian/infra/server/look.sh";
const erasingOf = (text: string): string => {
  const found = /^erasing\(\) \{[^\n]*\n[\s\S]*?^\}/m.exec(text);
  if (!found) throw new Error("no erasing function");
  return found[0];
};
const atHead = erasingOf(readFileSync(`${root}/${LOOK}`, "utf8"));
const atBase = erasingOf(execFileSync("git", ["show", `376914760194a32fe97be0fbc382c8ca44a74008:${LOOK}`], { cwd: root, encoding: "utf8" }));

// A `docker` that answers with what the real command printed, and with its exit code.
const bin = path.join(scratch, "bin");
mkdirSync(bin, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/bin/sh\ncat "${bin}/answer"\nexit "$(cat "${bin}/code")"\n`, { mode: 0o755 });

const alarm = (body: string): string => {
  const run = spawnSync("bash", ["-c", `export LC_ALL=C\nbackend=x\n${body}\nerasing`],
    { env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
  return run.status === 0 ? "ok" : "NOT OK";
};

const db = await isolatedDatabase();
const check = (name: string, env: Record<string, string> = {}, full = false) => {
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", "check"], {
    cwd: backend, encoding: "utf8",
    env: { ...process.env, DEPLOY_ENV: "test", ERASING: "off", DATABASE_URL: db.config.DATABASE_URL, ...env },
  });
  writeFileSync(path.join(bin, "answer"), run.stdout);
  writeFileSync(path.join(bin, "code"), String(run.status));
  const lines = run.stdout.trimEnd().split("\n");
  console.log(`${name}: exit ${run.status}, base ${alarm(atBase)}, head ${alarm(atHead)}${run.stderr ? `, stderr ${JSON.stringify(run.stderr)}` : ""}`);
  console.log(full ? run.stdout : `   ${lines[0]}\n   ... ${lines.at(-1)}`);
};
const line = (age: string) => db.pool.query("UPDATE erase_line SET line = clock_timestamp() - $1::interval", [age]);

try {
  check("brand-new database, before the first turn", {}, true);
  console.log(`   the loop's turn: ${(await advanceLine(db.pool)).status}`);
  for (const mode of ["off", "chats", "all"]) check(`new, after a turn, ${mode}`, { ERASING: mode });
  for (const age of ["71 hours 59 minutes", "72 hours 1 minute", "34 days", "24 hours 1 minute", "23 hours 59 minutes", "-3 days"]) {
    await line(age);
    check(`line ${age} old`, { ERASING: "all" });
    console.log(`   the loop's turn: ${JSON.stringify(await advanceLine(db.pool))}`);
  }
  await db.pool.query("DELETE FROM erase_line");
  check("no line row");
  check("no database", { DATABASE_URL: "postgresql://nobody@127.0.0.1:23979/none" });
  check("ERASING unsaid in staging", { DEPLOY_ENV: "staging", ERASING: "" });
} finally {
  await db.close();
}
