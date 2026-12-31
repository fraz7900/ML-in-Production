// Reviewer O, T-027 round 2. Planted faults without a change on disk (after the config of round 1).
// EACH=a,b+c: one project for each entry, `+` plants two in one project; `none` = as built.
// Each replacement must fit exactly once, or the run fails. Probes of this folder run too.
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url));
const modules = fileURLToPath(new URL("../../projects/yaarian/node_modules", import.meta.url));
const here = fileURLToPath(new URL(".", import.meta.url));

const U = "/src/safety/unfriend.ts";
const CALLS = "/src/calls/routes.ts";
const MEDIA = "/src/rooms/media.ts";
const DELIVERY = "/src/delivery.ts";
const BLOCK = "/src/safety/routes.ts";
const WORLDS = "/src/safety/erase/s7-worlds.test.ts";
const S7 = "/src/safety/erase/test-s7-world.ts";
const UPDATE = "  await db.query(\"UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1 AND removed_at IS NULL\", [id]);\n";
const RING = "facts.removed || facts.blockedEitherWay || facts.theirsStatus !== \"active\")";
const NOW = "  const now = await dbNow(db);\n";
const ONLY = "echo ? { only: EVENT_PROTOCOL_V3 }";
const only = (version) => [
  [U, NOW, `${NOW}  deliver([me === a ? b : a], (to) => services.delivery.event([to], { type: "call.ended", callId: "call_" + "a".repeat(22), reason: "hangup" } as never, undefined, undefined, { only: "yaarian.${version}" } as never));\n`],
  [DELIVERY, ONLY, "echo ? { only: (echo as unknown as { only?: EventProtocol }).only ?? EVENT_PROTOCOL_V3 }"],
];
const CLOSED = "(await one(db, \"SELECT 1 FROM accounts WHERE id = $1 AND closed_at IS NOT NULL\", [other]))";
const LATE = "(await one(db, \"SELECT 1 FROM accounts WHERE id = $1 AND closed_at < now() - interval '48 hours'\", [other]))";
const BLOCK_CONSENTS = "      await db.query(\"DELETE FROM consents WHERE friendship_id = ANY($1)\", [removed.rows.map((row) => row.id)]);\n";

const faults = {
  none: [], again2: [], again3: [], again4: [], again5: [], again6: [],     // as built, repeated
  // 321
  "body-gone": [[U, "    if (request.body !== undefined) throw new HttpError(400, \"invalid_request\");\n", ""]],
  "body-truthy": [[U, "request.body !== undefined", "request.body"]],
  // 324: the mark is never written; or only not once the chat has been erased (the fault of round 1)
  "mark-gone": [[U, UPDATE, ""]],
  "mark-gone-erased": [[U, UPDATE, `  if (await one(db, "SELECT 1 FROM friendships WHERE id = $1 AND chat_erased_at IS NOT NULL", [id])) return;\n${UPDATE}`]],
  // 301
  "ring-closed": [[CALLS, RING, "facts.removed || facts.blockedEitherWay)"]],
  "ring-closed-late": [[CALLS, RING,
    "facts.removed || facts.blockedEitherWay || (facts.theirsStatus !== \"active\" && !await one(db, \"SELECT 1 FROM friendships f JOIN accounts a ON a.id IN (f.account_a, f.account_b) WHERE f.id = $1 AND a.closed_at < now() - interval '48 hours'\", [friendshipId])))"]],
  "chat-closed-late": [["/src/friends.ts", "  if (friendship.removed_at || isBlocked || theirs !== \"active\") throw",
    "  const late = (await one<{ late: boolean }>(db, \"SELECT closed_at < now() - interval '48 hours' AS late FROM accounts WHERE id = $1\", [friendship.account_a === me ? friendship.account_b : friendship.account_a]))?.late;\n  if (friendship.removed_at || isBlocked || (theirs !== \"active\" && !late)) throw"]],
  // An early removal of a friend whose account is closed is told apart: 404 (only K is removed early).
  "early-delete-404": [[U, "    let stored = false;\n",
    "    if (await one(pool, \"SELECT 1 FROM accounts WHERE id = $1 AND closed_at IS NOT NULL\", [found.account_a === me ? found.account_b : found.account_a])) throw new HttpError(404, \"not_found\");\n    let stored = false;\n"]],
  // 325
  "since-moved": [[U, "SET removed_at = clock_timestamp() WHERE", "SET removed_at = clock_timestamp(), since = since - interval '1 hour' WHERE"]],
  // 322
  "event-v1": only("v1"), "event-v2": only("v2"), "event-v3": only("v3"),
  // 323
  "no-cleanup": [[MEDIA, "  await db.query(`INSERT INTO room_cleanup (call_id, stale_sid)",
    "  if ((await db.query(\"SELECT 1 FROM calls c JOIN friendships f ON f.id = c.friendship_id WHERE c.id = $1 AND f.removed_at IS NOT NULL\", [callId])).rowCount) return;\n  await db.query(`INSERT INTO room_cleanup (call_id, stale_sid)"]],
  "end-of-another": [[U, "    await endLiveCall(db, deliver, services, call, now,",
    "    await endLiveCall(db, deliver, { ...services, delivery: new Proxy(services.delivery, { get: (of, key) => key === \"event\" ? (to: string[], body: object) => of.event(to, { ...body, callId: \"call_\" + \"a\".repeat(22) } as never) : Reflect.get(of, key) }) }, call, now,"]],
  // No fault: U5 prints what both sides said and heard, and says when a frame came before the friend request.
  show: [["/src/safety/unfriend-privacy.test.ts", "    expect(afterRemoval).toEqual(afterBlock);\n",
    "    expect(afterRemoval).toEqual(afterBlock);\n    process.stdout.write(`SHOW ${afterRemoval.map((one, i) => `${i}: ${one.slice(0, 230)}`).join(\"\\nSHOW \")}\\n`);\n"],
  ["/src/safety/unfriend-privacy.test.ts", "    expect(seen[1]!.frames).toEqual(seen[0]!.frames);\n",
    "    expect(seen[1]!.frames).toEqual(seen[0]!.frames);\n    process.stdout.write(`SHOW frames ${JSON.stringify(seen[1]!.frames)}\\n`);\n"]],
  // 326: caller and callee swapped once the friendship is removed and nobody blocked
  swapped: [[CALLS, "session, await readCall(pool, id, session.accountId, config.CALL_MAX_DURATION_MINUTES));",
    "session, await (async () => { const row = await readCall(pool, id, session.accountId, config.CALL_MAX_DURATION_MINUTES); const odd = await one(pool, \"SELECT 1 FROM friendships f WHERE f.id = $1 AND f.removed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker IN (f.account_a, f.account_b) AND b.target IN (f.account_a, f.account_b))\", [row.friendship_id]); return odd ? { ...row, caller: row.callee, callee: row.caller } as CallRow : row; })());"]],
  // Older tests: what a block does to the unmarked friendship of a closed account
  "block-closed-more": [[BLOCK, BLOCK_CONSENTS,
    `${BLOCK_CONSENTS}      if (removed.rows.length && ${CLOSED}) await db.query("UPDATE friendships SET since = since - interval '1 hour' WHERE id = $1", [removed.rows[0]!.id]);\n`]],
  "block-closed-late-404": [[BLOCK, BLOCK_CONSENTS,
    `${BLOCK_CONSENTS}      if (removed.rows.length && ${LATE}) throw new HttpError(404, "not_found");\n`]],
  // The older tests without what this work put before the block
  "probe-no-delete": [[S7, "    await only(\"friendships\", async () => expect((await send(\"DELETE\", `/v1/friendships/${f}`, me)).statusCode, say()).toBe(204));\n", ""]],
  // A repair to propose for 401: every second probe blocks first, so both meet an unmarked friendship.
  "probe-by-turns": [[S7, "  async function probe(me: Person", "  let turns = 0;\n  async function probe(me: Person"],
    [S7, "    await only(\"friendships\", async () => expect((await send(\"DELETE\", `/v1/friendships/${f}`, me)).statusCode, say()).toBe(204));\n    tried(\"POST\", \"/v1/blocks\");\n    await only(\"blocks\", () => send(\"POST\", \"/v1/blocks\", me, { accountId: other.accountId }));\n",
      "    tried(\"POST\", \"/v1/blocks\");\n    const both = [() => only(\"friendships\", async () => expect((await send(\"DELETE\", `/v1/friendships/${f}`, me)).statusCode, say()).toBe(204)),\n      () => only(\"blocks\", () => send(\"POST\", \"/v1/blocks\", me, { accountId: other.accountId }))];\n    for (const one of turns++ % 2 ? both.reverse() : both) await one();\n"]],
  "worlds-no-last-delete": [[WORLDS, "      if (day === DAYS.at(-1)) await ask(\"DELETE /v1/friendships/:id\", `/v1/friendships/${d}`);\n", ""]],
};

const editsOf = (chosen) => chosen.flatMap((name) => {
  if (!faults[name]) throw new Error(`no fault ${name}`);
  return faults[name].map((one) => [name, ...one]);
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
        if (text.split(from).length !== 2) throw new Error(`fault ${fault} does not fit`);
        process.stdout.write(`APPLIED ${fault}\n`);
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
  test: { name, testTimeout: 60_000, hookTimeout: 60_000, include: ["src/**/*.test.ts", `${here}*.test.ts`] },
});

const each = (process.env.EACH ?? "none").split(",").filter(Boolean);
export default { test: { reporters: [`${here}short-reporter.mjs`], projects: each.map((name) => configOf(editsOf(name.split("+")), name)) } };
