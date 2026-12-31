// Reviewer O, T-027. Planted faults without a change on disk: FAULT names one or more (comma) entries below; none = as built.
// Each replacement must fit exactly once, or the run fails. Probes of this folder run too (aliases below).
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url));
const modules = fileURLToPath(new URL("../../projects/yaarian/node_modules", import.meta.url));
const here = fileURLToPath(new URL(".", import.meta.url));

const U = "/src/safety/unfriend.ts";
const WORLDS = "/src/safety/erase/s7-worlds.test.ts";
const DELETE_LINE = "      await ask(\"DELETE /v1/friendships/:id\", `/v1/friendships/${d}`);\n";
const faults = {
  "no-pair-key": [U, "  await lockMembership(db, a, b);\n", ""],
  "consent-left": [U, "  await db.query(\"DELETE FROM consents WHERE friendship_id = $1\", [id]);\n", ""],
  "event-sent": [U, "  const now = await dbNow(db);\n",
    "  const now = await dbNow(db);\n  deliver([a, b], (to) => services.delivery.event([to], { type: \"friendship.removed\", friendshipId: id } as never));\n"],
  "stranger-works": [U, " AND $2 IN (f.account_a, f.account_b)`", "`"],
  "unknown-404": [U, "    if (!found || found.removed_at) return reply.code(204).send();",
    "    if (!found) throw new HttpError(404, \"not_found\");\n    if (found.removed_at) return reply.code(204).send();"],
  "held-skipped": [U, "ORDER BY id FOR UPDATE`", "ORDER BY id FOR UPDATE SKIP LOCKED`"],
  "room-5xx": [U, "      if (!stored) throw error;\n", "      throw error;\n"],
  "no-recheck": [U, "  if (!still || still.removed_at) return;\n", ""],
  "repeat-takes-key": [U, "if (!found || found.removed_at) return reply", "if (!found) return reply"],
  "no-short-wait": [U, "await withinCallWait(db, () => db.query<CallRow>(`", "await (async (go: () => Promise<{ rows: CallRow[] }>) => go())(() => db.query<CallRow>(`"],
  "practice-left": [U, "WHERE state IN ('ringing','accepted')", "WHERE state IN ('ringing','accepted') AND kind = 'friend'"],
  "wrong-by": [U, "by: me, closeRoom", "by: me === a ? b : a, closeRoom"],
  "two-commits": [U, "  await db.query(\"DELETE FROM consents", "  await db.query(\"COMMIT\"); await db.query(\"BEGIN\");\n  await db.query(\"DELETE FROM consents"],
  // The old two-worlds test: as on main, only its list of routes knows the new one.
  "worlds-old": [WORLDS, DELETE_LINE, "      asked.add(\"DELETE /v1/friendships/:id\");\n"],
  // The proposed repair: the removal goes last, and on the last day only.
  "worlds-last": [[WORLDS, DELETE_LINE, ""],
    [WORLDS, "      // A block hides what lies behind it: G early", "      if (day === DAYS.at(-1)) await ask(\"DELETE /v1/friendships/:id\", `/v1/friendships/${d}`);\n      // A block hides what lies behind it: G early"]],
  // A friend whose account is closed can be rung: the caller hears another answer than after a block.
  "ring-closed": ["/src/calls/routes.ts", "facts.removed || facts.blockedEitherWay || facts.theirsStatus !== \"active\")",
    "facts.removed || facts.blockedEitherWay)"],
  // The same, but only from two days after the closing on.
  "ring-closed-late": ["/src/calls/routes.ts", "facts.removed || facts.blockedEitherWay || facts.theirsStatus !== \"active\")",
    "facts.removed || facts.blockedEitherWay || (facts.theirsStatus !== \"active\" && !await one(db, \"SELECT 1 FROM friendships f JOIN accounts a ON a.id IN (f.account_a, f.account_b) WHERE f.id = $1 AND a.closed_at < now() - interval '48 hours'\", [friendshipId])))"],
  // The chat with a closed account opens again once its closing is two days old.
  "chat-closed-late": ["/src/friends.ts", "  if (friendship.removed_at || isBlocked || theirs !== \"active\") throw",
    "  const late = (await one<{ late: boolean }>(db, \"SELECT closed_at < now() - interval '48 hours' AS late FROM accounts WHERE id = $1\", [friendship.account_a === me ? friendship.account_b : friendship.account_a]))?.late;\n  if (friendship.removed_at || isBlocked || (theirs !== \"active\" && !late)) throw"],
};

const named = (text) => (text ?? "").split(",").filter(Boolean);
const editsOf = (chosen) => chosen.flatMap((name) => {
  const fault = faults[name];
  if (!fault) throw new Error(`no fault ${name}`);
  return (Array.isArray(fault[0]) ? fault : [fault]).map((one) => [name, ...one]);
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
      return mine.reduce((text, [name, , from, to]) => {
        if (text.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
        process.stdout.write(`APPLIED ${name}\n`);
        return text.replace(from, () => to);
      }, code);
    },
  }],
  resolve: { alias: [
    { find: /^vitest$/, replacement: `${modules}/vitest/dist/index.js` },
    { find: /^pg$/, replacement: `${modules}/pg/lib/index.js` },
    { find: /^@yaarian\/shared$/, replacement: fileURLToPath(new URL("../../projects/yaarian/packages/shared/dist/index.js", import.meta.url)) },
    { find: /^#src\//, replacement: `${root}/src/` },
  ] },
  server: { fs: { strict: false } },
  test: { ...(name && { name }), testTimeout: 60_000, hookTimeout: 60_000, include: ["src/**/*.test.ts", `${here}*.test.ts`] },
});

// EACH=a,b+c: one project for each entry; `+` plants two in one project. FAULT=a,b: all of them together in one run.
const each = named(process.env.EACH);
export default each.length ? { test: { projects: each.map((name) => configOf(editsOf(name.split("+")), name)) } }
  : configOf(editsOf(named(process.env.FAULT)));
