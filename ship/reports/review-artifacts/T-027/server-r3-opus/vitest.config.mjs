// Reviewer O, T-027 round 3 (narrow pass). Planted faults without a change on disk (after the config of round 2).
// EACH=a,b+c: one project for each entry, `+` plants two in one project; `none` = as built.
// `q<N>-<shape>`: answer N (0 to 19, below) is wrong alike after a removal and after a block. `old` = the test before this pass.
// Each replacement must fit exactly once, or the run fails.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const top = fileURLToPath(new URL("../..", import.meta.url));
const root = `${top}projects/yaarian/services/backend`;
const modules = `${top}projects/yaarian/node_modules`;
const here = fileURLToPath(new URL(".", import.meta.url));
const at = (commit, file) => execFileSync("git", ["-C", top, "show", `${commit}:projects/yaarian/services/backend${file}`],
  { encoding: "utf8" });

const U = "/src/safety/unfriend.ts";
const BLOCK = "/src/safety/routes.ts";
const S7 = "/src/safety/erase/test-s7-world.ts";
const PRIVACY = "/src/safety/unfriend-privacy.test.ts";
const WORLD = "/src/safety/test-unfriend.ts";
const CLOSED = "(await one(db, \"SELECT 1 FROM accounts WHERE id = $1 AND closed_at IS NOT NULL\", [other]))";
const BLOCK_CONSENTS = "      await db.query(\"DELETE FROM consents WHERE friendship_id = ANY($1)\", [removed.rows.map((row) => row.id)]);\n";
const GONE = "  await db.query(\"DELETE FROM consents WHERE friendship_id = $1\", [id]);\n";
const THEIRS_CLOSED = "(await one(db, \"SELECT 1 FROM accounts WHERE id = $1 AND closed_at IS NOT NULL\", [me === a ? b : a]))";
const SINCE = "UPDATE friendships SET since = since - interval '1 hour' WHERE id = $1";
const WORDS = "UPDATE messages SET text = 'changed' WHERE id = (SELECT min(id) FROM messages WHERE friendship_id = $1)";
const blockMore = (sql, when = "") => [[BLOCK, BLOCK_CONSENTS,
  `${BLOCK_CONSENTS}      if (removed.rows.length && ${CLOSED}${when}) await db.query("${sql}", [removed.rows[0]!.id]);\n`]];
const removeMore = (sql) => [[U, GONE, `${GONE}  if (${THEIRS_CLOSED}) await db.query("${sql}", [id]);\n`]];
const TURN = "const removalFirst = unmarked++ % 2;";
const turn = (to) => [[S7, TURN, to]];
const ADD = "      sent.add(`unmarked: ${removalFirst ? \"removal\" : \"block\"} first`);\n";

const faults = {
  none: [], again2: [], again3: [], again4: [], again5: [],
  // 411: the block, or the removal, writes too much on the unmarked friendship of a closed account
  "block-since": blockMore(SINCE),
  "block-words": blockMore(WORDS),
  "remove-since": removeMore(SINCE),
  "remove-words": removeMore(WORDS),
  // the same for a block, only where a room of the pair is still to be closed (E and F)
  "block-held": blockMore(SINCE,
    " && (await one(db, \"SELECT 1 FROM room_cleanup r JOIN calls c ON c.id = r.call_id WHERE c.friendship_id = $1\", [removed.rows[0]!.id]))"),
  // 411: only one order happens; never an unmarked one; every second call whatever the row; what happened, printed
  "only-block": turn("unmarked++; const removalFirst = 0;"),
  "only-removal": turn("unmarked++; const removalFirst = 1;"),
  "never-unmarked": [[S7, "if (before.get(\"friendships\")!.get(f)?.removed_at === null) {", "if (unmarked < 0) {"]],
  print: [[S7, ADD, `${ADD}      process.stdout.write(\`TURN seed=\${seed} \${name(me)}->\${name(other)} \${phase} \${removalFirst ? "removal" : "block"} first, step \${log.length}\\n\`);\n`]],
  // 412
  old: [[PRIVACY, null, () => at("3b2861dbb", PRIVACY)]],
};

const MARK = "  await app.ready();\n";
const planted = (name) => {
  const found = /^q(\d+)-(ok|code|status|field)$/.exec(name);
  if (!found) return undefined;
  return [[WORLD, MARK, `  (await import("${here}wrong-answer.mjs")).plant(app, suite.pool, ${found[1]}, "${found[2]}");\n${MARK}`]];
};

const editsOf = (chosen) => chosen.flatMap((name) => {
  const mine = faults[name] ?? planted(name);
  if (!mine) throw new Error(`no fault ${name}`);
  return mine.map((one) => [name, ...one]);
});

const configOf = (edits, name) => ({
  root,
  plugins: [{
    name: "planted-faults",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0];
      const mine = edits.filter(([, file]) => path.endsWith(file));
      if (!mine.length) return undefined;
      return mine.reduce((text, [fault, , from, to]) => {
        if (from === null) { process.stdout.write(`APPLIED ${fault}\n`); return to(); }
        if (text.split(from).length !== 2) throw new Error(`fault ${fault} does not fit`);
        process.stdout.write(`APPLIED ${fault}\n`);
        return text.replace(from, () => to);
      }, code);
    },
  }],
  resolve: { alias: [
    { find: /^vitest$/, replacement: `${modules}/vitest/dist/index.js` },
    { find: /^pg$/, replacement: `${modules}/pg/lib/index.js` },
    { find: /^#src\//, replacement: `${root}/src/` },
  ] },
  server: { fs: { strict: false } },
  test: { name, testTimeout: 60_000, hookTimeout: 60_000, include: ["src/**/*.test.ts"] },
});

const each = (process.env.EACH ?? "none").split(",").filter(Boolean);
export default { test: { reporters: [`${here}short-reporter.mjs`], projects: each.map((name) => configOf(editsOf(name.split("+")), name)) } };
