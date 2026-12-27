// Run from the worktree root: node data/f7f-o/replay.mjs <id>...   One fault at a time, restored in a finally.
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadavg } from "node:os";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const HEAD = "7a00f44995b7f46e051f014e71902b39d0dc4c5c", BASE = "f83d26758142630397f90f84ed219a2e63260e02";
const backend = resolve("projects/yaarian/services/backend"), here = resolve("data/f7f-o");
const story = "safety/erase/f7-story.test.ts", clock = "safety/erase/f7-clock.test.ts", routes = "safety/routes.ts";
const show = (commit, name) => {
  const r = spawnSync("git", ["show", `${commit}:projects/yaarian/services/backend/src/${name}`], { encoding: "utf8" });
  assert.equal(r.status, 0);
  return r.stdout;
};
assert.equal(spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(), HEAD);

const refusal = 'if (body.messageId && !evidence) throw new HttpError(404, "not_found");';
const firstRefusal = (inside) => `if (body.messageId && !evidence) {
        if (!faultOnce) {
          faultOnce = true;
          const seen = await db.query("SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype='advisory' AND classid=81045 AND objid=7 AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted");
          logO("fault taken, DELETE waiters=" + seen.rows[0].waiting);
          await new Promise((r) => setTimeout(r, 320));
          ${inside}
        }
        throw new HttpError(404, "not_found");
      }`;
const strayRow = firstRefusal(`await pool.query("INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until) VALUES ($1,$2,$3,'chat','other',$4,now(),now() + interval '30 days')", [newOpaqueId("rpt"), me, target, body.messageId]);
          logO("stray row stored, then 404");`);
const attempts = ["if (await attempt()) return;",
  'const counted = await attempt();\n    probeTry++;\n    logO("attempt " + tries + " counted=" + counted);\n    if (counted) return;'];
const erase5 = [`src/${clock}`, "-t", "case 5: erase"], report5 = [`src/${clock}`, "-t", "case 5: report"];
const during4 = [`src/${clock}`, "-t", "case 4: a block during"];
const reportCall = "const reply = await due.report();\n          overlapped";
const wait = (n, ms) => `if (probeTry === ${n}) await delay(${ms});`;

// id: { edits: [[file, from, to]...], tests, baseClock? }
const jobs = {
  lost: { edits: [[routes, refusal, firstRefusal('logO("return without INSERT, then 204"); return;')]], tests: erase5 },
  truncated: { edits: [["chat.ts", "listResponse(ChatMessage, rows.map", "listResponse(ChatMessage, rows.slice(1).map"]],
    tests: [`src/${story}`, "-t", "case 1: L blocks|case 2:|case 9:"] },
  caller: { edits: [[routes, 'const callEnded = endedAtSql("f", "$3");', 'const callEnded = endedAtSql("f", "c.caller");']],
    tests: [`src/${story}`, "-t", "case 1:"] },
  // Own fault: the report is refused, but a row was stored all the same, in an attempt whose overlap is missed.
  stray: { edits: [[routes, refusal, strayRow]], tests: erase5 },
  strayOld: { edits: [[routes, refusal, strayRow]], tests: erase5, baseClock: true },
  // Own fault, other order: the first report answers 204 and never reaches its INSERT.
  noInsert: { edits: [[routes, "const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports",
    'if (!faultOnce) { faultOnce = true; logO("return before INSERT"); return; }\n      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports']], tests: report5 },
  // The friend list is always empty: is the expected answer of cases 1 and 2 checked there too?
  friendList: { edits: [["friends.ts", "return listResponse(Friendship, rows.map(friendshipView));",
    'logO("list of " + rows.length + " emptied"); return listResponse(Friendship, rows.slice(0, 0).map(friendshipView));']],
    tests: [`src/${story}`, "-t", "case 1:|case 2:|case 9:"] },
  // No fault below: only waits, so that the 250 ms run out early, in the middle or late. These must stay green.
  slowErase: { edits: [[clock, ...attempts],
    [clock, 'const started = first === "report" ? due.report() : round();', `const started = first === "report" ? due.report() : round();\n    ${wait(0, 400)}`],
    [clock, reportCall, `${wait(1, 320)}\n          ${reportCall}`]], tests: erase5 },
  slowLate: { edits: [[clock, ...attempts],
    [clock, "expect(await storedEvidence()).toEqual([]);\n          expect(await due.kept()).toEqual(intact);",
      `expect(await storedEvidence()).toEqual([]);\n          ${wait(0, 320)}\n          expect(await due.kept()).toEqual(intact);`],
    [clock, reportCall, `${wait(1, 235)}\n          ${reportCall}`]], tests: erase5 },
  slowReport: { edits: [[clock, ...attempts], [routes, "const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports",
    'if (!faultOnce) { faultOnce = true; logO("2.2 s before INSERT"); await new Promise((r) => setTimeout(r, 2200)); }\n      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports']], tests: report5 },
  slowBlock: { edits: [[clock, ...attempts], [clock, "const job = round();", `const job = round();\n        ${wait(0, 400)}`],
    [clock, "blockFinished = block();", `${wait(1, 320)}\n          blockFinished = block();`]], tests: during4 },
};

const env = { ...process.env, YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_f7fo_test" };
delete env.DATABASE_URL; delete env.REDIS_URL;
const replaceOnce = (text, from, to) => {
  assert.equal(text.split(from).length, 2, from);
  return text.replace(from, () => to);
};
for (const id of process.argv.slice(2)) {
  const job = jobs[id];
  assert(job, id);
  const loaded = `${here}/${id}.loaded`;
  const log = (s) => { console.log(id, s); appendFileSync(`${here}/runs.log`, `${id} ${s}\n`); };
  const names = [...new Set([...job.edits.map(([name]) => name), ...(job.baseClock ? [clock] : [])])];
  const saved = names.map((name) => {
    const path = `${backend}/src/${name}`, original = readFileSync(path, "utf8");
    assert.equal(original, show(HEAD, name));
    return { name, path, original };
  });
  writeFileSync(loaded, "");
  try {
    for (const { name, path, original } of saved) {
      const edits = job.edits.filter(([file]) => file === name);
      if (!edits.length) { writeFileSync(path, show(BASE, name)); continue; }
      const head = `import { appendFileSync as appendO } from "node:fs";\nconst logO = (m: string) => appendO(${JSON.stringify(loaded)}, m + "\\n");\nlogO("loaded ${name}");\nlet faultOnce = false;\nlet probeTry = 0;\nvoid faultOnce; void probeTry;\n`;
      writeFileSync(path, head + edits.reduce((text, [, from, to]) => replaceOnce(text, from, to), original));
    }
    const result = spawnSync("../../node_modules/.bin/vitest", ["run", "--maxWorkers=1", "--no-fsModuleCache", "--reporter=verbose",
      ...job.tests], { cwd: backend, env, encoding: "utf8" });
    writeFileSync(`${here}/${id}.log`, result.stdout + result.stderr);
    log(`exit=${result.status} ${(result.stdout.match(/Tests +[^\n]+/g) ?? ["see log"]).at(-1)} load=${loadavg()[0].toFixed(1)}`);
    for (const name of new Set(job.edits.map(([file]) => file))) assert(readFileSync(loaded, "utf8").includes(`loaded ${name}`));
  } finally {
    for (const { path, original } of saved) writeFileSync(path, original);
    for (const { name, path } of saved) assert.equal(readFileSync(path, "utf8"), show(HEAD, name));
    log(`restored ${saved.length} file(s), byte checked`);
  }
}
