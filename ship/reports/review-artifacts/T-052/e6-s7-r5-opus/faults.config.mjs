// Opus, S7 round 5. RUN="new:queued:story,old:queued:story": one vitest project each. "old" loads the S7 test files as they
// were at f6ddaec04 (git show), "new" as they are. A fault changes a source only while it loads; "LOADED" and "MARK" on
// stderr prove that it was loaded and what it did. Nothing under src/ is written.
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const flip = "UPDATE accounts SET receive_calls = NOT receive_calls WHERE profile_erased_at IS NULL";
const bad = "INSERT INTO file_bytes(file_id,bytes) VALUES ('s7_missing','a')";           // refused at COMMIT (deferred)
const twice = `DO $$ BEGIN PERFORM pg_sleep(0.15); ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'after two'; END $$`;
const code = '.then(() => "ok", (error) => error.code ?? error.message)';

const chat = (body) => [[E + "chat-step.ts", "if (batch.deleted > 0) {", `if (batch.deleted > 0) {\n${body}`]];
const goOn = (body) => [[E + "main.ts", "const result = await goOnLine(pool);",
  `${body}\n  const result = await goOnLine(pool);`]];
const clean = (body) => [["src/auth/small-clean.ts", "  if (connectFailed) return;\n  try {",
  `  if (connectFailed) return;\n${body}\n  try {`]];
// The second query goes out before the refused COMMIT has answered.
const queued = `{ const c = await pool.connect();
  try { await c.query("BEGIN"); await c.query(${JSON.stringify(bad)});
    const first = c.query("COMMIT")${code};
    const second = c.query(${JSON.stringify(twice)})${code};
    s7Proof("queued " + JSON.stringify(await Promise.all([first, second])));
  } finally { c.release(); } }`;

const FAULTS = {
  none: [],
  // ---- 2190
  queued: chat(queued),
  queuedGoOn: goOn(queued),                      // heard in onlyTheLine
  queuedClean: clean(queued),                    // heard after the small cleaning
  // Nobody waits for either answer, every error is swallowed, the client is given back at once.
  floating: chat(`{ const c = await pool.connect();
    await c.query("BEGIN"); await c.query(${JSON.stringify(bad)});
    c.query("COMMIT")${code}.then((r) => s7Proof("floating first " + r));
    c.query(${JSON.stringify(twice)})${code}.then((r) => s7Proof("floating second " + r));
    c.release(); }`),
  // Given back with the COMMIT under way; pool.query takes the same connection again.
  reused: chat(`{ const c = await pool.connect();
    await c.query("BEGIN"); await c.query(${JSON.stringify(bad)});
    const first = c.query("COMMIT")${code};
    c.release();
    const second = pool.query(${JSON.stringify(twice)})${code};
    s7Proof("reused " + JSON.stringify(await Promise.all([first, second]))); }`),
  // ---- 2201
  noReplica: [[E + "test-s7-model.ts", 'await db.query("SET LOCAL session_replication_role = replica");',
    's7Proof("move without replica");']],
  // A command that only says that it moves the time, and writes and puts back.
  sayMoving: goOn(`{ const c = await pool.connect(); try { await c.query("BEGIN"); await c.query("SET LOCAL s7.moving = 'on'");
    const n = await c.query("${flip}"); await c.query("COMMIT"); await c.query("${flip}");
    s7Proof("said moving, changed " + n.rowCount); } finally { c.release(); } }`),
  // The same with both writes under the setting: nothing outside the exemption is left to be seen.
  sayMovingBoth: goOn(`{ const c = await pool.connect(); try { for (let i = 0; i < 2; i++) { await c.query("BEGIN");
    await c.query("SET LOCAL s7.moving = 'on'"); const n = await c.query("${flip}"); await c.query("COMMIT");
    s7Proof("said moving, changed " + n.rowCount); } } finally { c.release(); } }`),
  // ---- earlier strengths
  end: chat(`{ const c = await pool.connect(); try { await c.query("BEGIN"); await c.query("${flip}"); await c.query("END");
    await c.query("${flip}"); s7Proof("end"); } finally { c.release(); } }`),
  chain: chat(`{ const c = await pool.connect(); try { await c.query("BEGIN"); await c.query("${flip}");
    await c.query("COMMIT AND CHAIN"); await c.query("${flip}"); await c.query("COMMIT"); s7Proof("chained"); }
    finally { c.release(); } }`),
  doError: chat(`try { await pool.query(${JSON.stringify(twice)}); } catch (error) { s7Proof("alone: " + error.message); }`),
  replica: goOn(`{ const c = await pool.connect(); try { await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica"); const n = await c.query("${flip}");
    await c.query("COMMIT"); s7Proof("replica " + n.rowCount); } finally { c.release(); } }`),
  micro1: goOn(`s7Proof("1 us back " + (await pool.query("UPDATE erase_line SET line = line - interval '1 microsecond' RETURNING line::text")).rows[0].line);`),
  latestEnd: [[E + "ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
    "export const endedForGoodAtSql = (friendship: string): string => `GREATEST("]],
};

const S7 = ["test-s7-journal.ts", "test-s7-model.ts", "test-s7-world.ts", "s7-model.test.ts", "s7-worlds.test.ts",
  "s7-cases.test.ts"];
const before = (name) => execFileSync("git", ["show",
  `f6ddaec046fe1002442951395773ca0adb1993f9:projects/yaarian/services/backend/${E}${name}`], { encoding: "utf8" });
const ONLY = { story: ["s7-cases.test.ts", 'it("empties the opener', 'it.only("empties the opener'],
  block40: ["s7-cases.test.ts", 'it("does not put the chat off', 'it.only("does not put the chat off'],
  model: ["s7-model.test.ts", "it.each(SEEDS)(", "it.only.each(SEEDS)("] };
const FILE = { story: "cases", block40: "cases", model: "model", cases: "cases", worlds: "worlds" };

const plant = (age, name, files) => ({ name: `s7r5-${age}-${name}`, enforce: "pre", transform(source, id) {
  const file = id.split("?")[0];
  const old = age === "old" && S7.find((test) => file.endsWith(`/services/backend/${E}${test}`));
  let text = old ? before(old) : source;
  let hit = false;
  const swap = (from, to) => {
    const found = text.split(from).length - 1;
    if (found !== 1) throw new Error(`fault ${name}: found ${found} times in ${file}`);
    text = text.replace(from, () => to);
  };
  const only = ONLY[files];
  if (only && file.endsWith(`/services/backend/${E}${only[0]}`)) swap(only[1], only[2]);
  for (const [target, from, to] of FAULTS[name]) {
    if (!file.endsWith(`/services/backend/${target}`)) continue;
    swap(from, to);
    hit = true;
  }
  if (hit || old) process.stderr.write(`LOADED ${age}:${name} ${file.split("/src/")[1]}${old ? " (old text)" : ""}\n`);
  if (hit) {
    text += `\nfunction s7Proof(what) { process.stderr.write(${JSON.stringify(`MARK ${age}:${name} `)} + what + "\\n"); }\n`;
  }
  return text === source ? undefined : { code: text, map: null };
} });

export default { root: process.cwd(), test: { fsModuleCache: false, projects: process.env.RUN.split(",").map((entry) => {
  const [age, name, files] = entry.split(":");
  if (!FAULTS[name] || !["old", "new"].includes(age)) throw new Error(`no such run ${entry}`);
  return { root: process.cwd(), plugins: [plant(age, name, files)], test: { name: `${age}-${name}-${files}`,
    ...(files === "unit" ? { dir: here, include: [`${here}/unit.test.ts`], env: { S7_AGE: age } }
      : { dir: "src", include: [`safety/erase/s7-${FILE[files]}.test.ts`] }),
    testTimeout: 60_000, hookTimeout: 30_000 } };
}) } };
