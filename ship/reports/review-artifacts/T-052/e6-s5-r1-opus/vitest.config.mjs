// Fresh Opus (O), T-052 S5 round 1. Faults are planted in memory while a module loads; no tracked file changes.
import { readFileSync } from "node:fs";
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT ?? "none";
const STEP = "safety/erase/call-step.ts";
const code = {
  // [file, exact text, replacement]
  stateAccepted: [STEP, "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state <> 'ringing'"],
  stateRinging: [STEP, "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state <> 'accepted'"],
  noExpired: [STEP, "'ended', 'expired', 'declined', 'cancelled'", "'ended', 'declined', 'cancelled'"],
  noProvisioning: [STEP, "AND NOT EXISTS (SELECT 1 FROM room_provisioning WHERE call_id = c.id)", ""],
  releasedIsFree: [STEP, "FROM room_provisioning WHERE call_id = c.id", "FROM room_provisioning WHERE call_id = c.id AND state <> 'released'"],
  inboxAnyState: [STEP, "WHERE room_name = c.id AND state = 'pending'", "WHERE room_name = c.id"],
  dueCleanupOnly: [STEP, "FROM room_cleanup WHERE call_id = c.id", "FROM room_cleanup WHERE call_id = c.id AND retry_at <= clock_timestamp()"],
  noReadyInDelete: [STEP, "AND ${due} AND ${ready}`, values", "AND ${due}`, values"],
  noRecheckCount: [STEP, "if (deleted.rowCount !== rows.length)", "if (deleted.rowCount === 0)"],
  noForUpdate: [STEP, " LIMIT $2 FOR UPDATE OF c", " LIMIT $2"],
  noLockTimeout: [STEP, "await db.query(`SET LOCAL lock_timeout = ${LOCK_TIMEOUT_MS}`);", ""],
  noTotalLimit: [STEP, ", transactionTimeoutMs: BUDGET_MS", ""],
  waitsSaysNothing: [STEP, 'left ? "waits_for_room" : "nothing_left"', '"nothing_left"'],
  workOnlyReady: [STEP, "WHERE ${friendCalls(`${friendship}.id`)})`", "WHERE ${friendCalls(`${friendship}.id`)} AND ${ready})`"],
  noKey: [STEP, 'if (!await lockErasePair(db, friendshipId)) return result("nothing_left");', "void lockErasePair;"],
  noDueInParticipants: [STEP, "WHERE call_id = ANY($2) AND ${due}`", "WHERE call_id = ANY($2) AND $1::text IS NOT NULL`"],
  noDueInCalls: [STEP, "WHERE c.id = ANY($2) AND ${due} AND ${ready}`", "WHERE c.id = ANY($2) AND $1::text IS NOT NULL AND ${ready}`"],
  noKind: [STEP, "`c.friendship_id = ${id} AND c.kind = 'friend'`", "`c.friendship_id = ${id}`"],
  batch10: [STEP, "const BATCH_SIZE = 50", "const BATCH_SIZE = 10"],
  fkRaw: [STEP, 'error.constraint === "room_cleanup_call_id_fkey" ||', ""],
  fkProvisioningRaw: [STEP, '|| error.constraint === "room_provisioning_call_id_fkey"', ""],
  pairShared: ["db.ts", "SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))",
    "SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))"],
};
if (name !== "none" && name !== "baseDoor" && !code[name]) throw new Error(`no fault ${name}`);
const plant = {
  name: "s5o-fault", enforce: "pre",
  transform(source, id) {
    if (name === "baseDoor") {
      const file = ["mint-precheck", "mint-snapshot"].find((one) => id.split("?")[0] === `${BACKEND}/src/rooms/${one}.ts`);
      if (!file) return undefined;
      process.stderr.write(`APPLIED base ${file}\n`);
      return { code: readFileSync(`${HERE}base-${file}.ts.txt`, "utf8"), map: null };
    }
    if (name === "none" || id.split("?")[0] !== `${BACKEND}/src/${code[name][0]}`) return undefined;
    const [, from, to] = code[name];
    if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
    process.stderr.write(`APPLIED ${name}\n`);
    return { code: source.replace(from, () => to), map: null };
  },
};
const packages = {
  name: "s5o-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    return undefined;
  },
};
const probe = process.env.PROBE;
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: 1, silent: false, reporters: ["verbose"], testTimeout: probe ? 240_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
