// Own config of this review: probes in this folder run against the real server code, and a fault is put in while a module
// is loaded (FAULT=name), so that no source file is ever changed. A fault that finds nothing to replace throws.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const HERE = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/t041-s6b2-opus-r1";
const YAARIAN = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian";
const BACKEND = `${YAARIAN}/services/backend`;

type Edit = [file: string, from: string, to: string];
const EVENT = `(account) => delivery.event([account], { type: "talk.request.updated", request }));`;
export const FAULTS: Record<string, Edit[]> = {
  "block-looks-shorter": [["talk/view.ts", "expiresAt: row.expires_at.toISOString()",
    "expiresAt: new Date(row.expires_at.getTime() - (row.status === 'withdrawn_block' ? 5000 : 0)).toISOString()"]],
  "closing-looks-shorter": [["talk/view.ts", "expiresAt: row.expires_at.toISOString()",
    "expiresAt: new Date(row.expires_at.getTime() - (row.status === 'withdrawn_closed' ? 5000 : 0)).toISOString()"]],
  "block-reads-cancelled": [["talk/view.ts", `SHOWN_STATUSES.includes(row.status) ? row.status : "closed"`,
    `row.status === "withdrawn_block" ? "cancelled" : SHOWN_STATUSES.includes(row.status) ? row.status : "closed"`]],
  "told-before-commit": [["talk/view.ts", EVENT, `() => undefined);
  for (const account of told.filter((one) => one !== closed)) void delivery.event([account], { type: "talk.request.updated", request });`]],
  "block-and-closing-tell-early": [
    ["talk/end.ts", "(BETWEEN_SQL, [a, b])).rows) talkUpdated(deliver,", "(BETWEEN_SQL, [a, b])).rows) talkUpdated(((who: string[], run: (one: string) => unknown) => who.forEach((one) => void run(one))) as unknown as Deliver,"],
    ["talk/end.ts", "(OF_SQL, [id])).rows) talkUpdated(deliver,", "(OF_SQL, [id])).rows) talkUpdated(((who: string[], run: (one: string) => unknown) => who.forEach((one) => void run(one))) as unknown as Deliver,"]],
  "closing-forgets-held":[["talk/end.ts", `endOpen("requester = $1 OR recipient = $1"`, `endOpen("NOT held AND (requester = $1 OR recipient = $1)"`]],
  "block-forgets-held": [["talk/end.ts", `endOpen("(requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1)"`,
    `endOpen("NOT held AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))"`]],
  "closing-forgets-run-out": [["talk/end.ts", `endOpen("requester = $1 OR recipient = $1"`,
    `endOpen("expires_at > clock_timestamp() AND (requester = $1 OR recipient = $1)"`]],
  "no-row-lock": [["talk/end.ts", "ORDER BY id FOR UPDATE)", "ORDER BY id)"]],
  "time-of-the-start": [["talk/end.ts", "CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE '${status}'",
    "CASE WHEN r.expires_at <= now() THEN 'expired' ELSE '${status}'"]],
  "wrong-end-time": [["talk/end.ts", "GREATEST(clock_timestamp(), r.created_at) FROM open", "r.created_at FROM open"]],
  "no-greatest": [["talk/end.ts", "GREATEST(clock_timestamp(), r.created_at) FROM open", "clock_timestamp() FROM open"]],
  "expired-tells-nobody": [["talk/end.ts", "(BETWEEN_SQL, [a, b])).rows)", "(BETWEEN_SQL, [a, b])).rows.filter((row) => row.status !== 'expired'))"]],
  "block-requests-after-call": [["safety/routes.ts", "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n", ""],
    ["safety/routes.ts", "      deliver([me], (account) => delivery.event([account], { type: \"block.applied\"",
      "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n      deliver([me], (account) => delivery.event([account], { type: \"block.applied\""]],
  "block-requests-before-keys": [["safety/routes.ts", "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n", ""],
    ["safety/routes.ts", "      await lockMembership(db, me, other);\n",
      "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n      await lockMembership(db, me, other);\n"]],
  "closing-talk-before-friends": [["auth/replace.ts", "  await endTalkRequestsOf(db, deliver, delivery, old.id);\n", ""],
    ["auth/replace.ts", "  await endRequestsOf(db, deliver, delivery, old.id);",
      "  await endTalkRequestsOf(db, deliver, delivery, old.id);\n  await endRequestsOf(db, deliver, delivery, old.id);"]],
  "block-shared-keys": [["db.ts", `await lockPairKeys(db, [a, b], "exclusive");`, `await lockPairKeys(db, [a, b], "shared");`]],
  "old-block": [["safety/routes.ts", "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n",
    `      await db.query("UPDATE talk_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END, closed_at = GREATEST(clock_timestamp(), created_at) WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))", [me, other]);\n`]],
};

const fault = process.env.FAULT;
if (fault && !FAULTS[fault]) throw new Error(`unknown fault ${fault}`);
const plugin = {
  name: "planted-fault", enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!fault || !id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[fault]!) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${fault} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    const marks = `${HERE}/logs/applied.txt`;
    writeFileSync(marks, `${existsSync(marks) ? readFileSync(marks, "utf8") : ""}${fault} ${file}\n`);
    return { code: changed, map: null };
  },
};

export default {
  root: BACKEND,
  plugins: [plugin],
  resolve: { alias: [
    { find: /^vitest$/, replacement: `${YAARIAN}/node_modules/vitest/dist/index.js` },
    { find: /^@yaarian\/shared$/, replacement: `${YAARIAN}/packages/shared/dist/index.js` },
    { find: /^@src\//, replacement: `${BACKEND}/src/` },
  ] },
  test: { include: [`${HERE}/*.probe.test.ts`, `${BACKEND}/src/talk/*.test.ts`, `${BACKEND}/src/t041-s5h*.test.ts`,
    `${BACKEND}/src/calls-closing.test.ts`], testTimeout: 120_000, hookTimeout: 60_000, dir: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra" },
};
