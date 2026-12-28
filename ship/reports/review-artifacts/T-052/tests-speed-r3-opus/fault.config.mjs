// Round 3 reviewer's faults. They change the source only while vitest loads it; no tracked file changes.
// PLANT: names of faults, comma separated. TESTSRC: base (92439e08) or prev (170d4a30); absent = the head's own test file.
// Marks on stderr: "R3-LOADED <names>" when consent/v3.ts was changed, "R3-TEST <which>" when the test file was swapped,
// "R3-HIT <name> <ms>" when a fault really made a request wait.
import { readFileSync } from "node:fs";

const names = (process.env.PLANT ?? "").split(",").filter(Boolean);
const testSource = process.env.TESTSRC;

function swap(code, from, to) {
  if (code.split(from).length !== 2) throw new Error(`R3: anchor not found once: ${from.slice(0, 60)}`);
  return code.replace(from, () => to);
}

const HELPERS = `
const R3 = new Set<string>(${JSON.stringify(names)});
const r3nap = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
const r3met = new WeakSet<object>();
const r3say = (name: string, since: number, who: string) => process.stderr.write("R3-HIT " + name + " " + Math.round(performance.now() - since) + " ms " + who + "\\n");
const r3who = (pool: unknown) => ((pool as { options: { application_name?: string } }).options.application_name ?? "").slice(5, 12);
// Two slots for every consent request and every held mint of the process, as a pool of its own that is too small.
let r3used = 0;
const r3queue: Array<() => void> = [];
const r3take = async () => { if (r3used < 2) { r3used += 1; return; } await new Promise<void>((resolve) => { r3queue.push(resolve); }); };
const r3give = () => { const next = r3queue.shift(); if (next) next(); else r3used -= 1; };
// Tries a statement that takes no wait (SKIP LOCKED or NOWAIT) until it gives a row or ms are over, then goes on.
async function r3until(db: PoolClient, sql: string, args: unknown[], ms: number): Promise<boolean> {
  const end = performance.now() + ms;
  let waited = false;
  while (performance.now() < end) {
    if (await one(db, sql, args)) return waited;
    waited = true;
    await r3nap(50);
  }
  return waited;
}
async function r3faults(db: PoolClient, services: Services, { scope }: PairRequest): Promise<void> {
  const since = performance.now();
  const { pool } = services;
  const who = r3who(pool);
  // V's look at F's held owner row waits, but only for a part of F's second.
  if (R3.has("short600") && await r3until(db, "SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR SHARE SKIP LOCKED",
    [scope.friendshipId, scope.friend], 600)) r3say("short600", since, who);
  // Round 2's rowOnce, written again: 1.3 s, and a pool that waited once does not wait again.
  if (R3.has("rowOnce") && !r3met.has(pool) && await r3until(db,
    "SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR SHARE SKIP LOCKED", [scope.friendshipId, scope.friend], 1_300)) {
    r3met.add(pool); r3say("rowOnce", since, who);
  }
  // A forgotten condition: the lock on the live calls is taken for everybody's calls.
  if (R3.has("allCalls")) await db.query("SELECT 1 FROM calls WHERE state = 'accepted' FOR SHARE");
  // A write to the table the parked mint waits for, in a savepoint: the wait ends at the 1 s lock cap and the reply goes on.
  if (R3.has("tableAlways") || (R3.has("tableOnce") && !r3met.has(pool))) {
    r3met.add(pool);
    await db.query("SAVEPOINT r3");
    try { await db.query("DELETE FROM call_participants WHERE false"); } catch { await db.query("ROLLBACK TO SAVEPOINT r3"); r3say("table", since, who); }
  }
  // The builder's named gap, in a form that works: the budgeted client cannot roll back to a savepoint (it sends set_config first,
  // so the caught form above ends in 500). Here the raw client does it, and a pool that waited once does not try again.
  if (R3.has("tableMet") && !r3met.has(pool)) {
    const raw = Object.getPrototypeOf(db) as PoolClient;
    await raw.query("SAVEPOINT r3");
    try { await db.query("DELETE FROM call_participants WHERE false"); } catch { await raw.query("ROLLBACK TO SAVEPOINT r3"); r3met.add(pool); r3say("tableMet", since, who); }
  }
  // V looks without a lock whether F's request still waits, and goes on when it has ended.
  if (R3.has("friendWait") && who === "viewer_") {
    while ((await one(db, "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name LIKE 't029\\\\_friend\\\\_%' AND wait_event_type = 'Lock'", []))) await r3nap(30);
    r3say("friendWait", since, who);
  }
  // The same write, nothing caught.
  if (R3.has("tablePlain")) await db.query("DELETE FROM call_participants WHERE false");
  // One key for all consent requests, exclusive for a write, shared for a look.
  if (R3.has("oneKey")) await db.query("SELECT pg_advisory_xact_lock_shared(77, 77)");
}
`;

const EDITS = [
  [`export function registerConsentV3(`, `${HELPERS}\nexport function registerConsentV3(`],
  [`async function readReply(db: PoolClient, services: Services, request: PairRequest, writer: string) {
`, `async function readReply(db: PoolClient, services: Services, request: PairRequest, writer: string) {
  await r3faults(db, services, request);
`],
  [`      const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
      return inBudget(pool, timing, async (db) =>
        readReply(db, services, await openPairRequest(db, services, id, me, false, timing.arrivedAt), writer));`,
  `      const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
      // Harmless by itself: a viewer who is off costs one more look through the pool.
      if (R3.has("offExtra") && !(await pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, me])).rowCount) {
        await pool.query("SELECT 1");
      }
      const since = performance.now();
      const slotted = R3.has("slots") && !r3who(pool).startsWith("setup");
      if (slotted) { await r3take(); if (performance.now() - since > 50) r3say("slots", since, r3who(pool)); }
      try {
        return await inBudget(pool, timing, async (db) =>
          readReply(db, services, await openPairRequest(db, services, id, me, false, timing.arrivedAt), writer));
      } finally { if (slotted) r3give(); }`],
  [`  const request = await openPairRequest(db, services, id, me, !update.enabled, arrival.arrivedAt);
`, `  if (R3.has("oneKey")) await db.query("SELECT pg_advisory_xact_lock(77, 77)");
  const request = await openPairRequest(db, services, id, me, !update.enabled, arrival.arrivedAt);
`],
  [`      return changeWithin(pool, { ms: Math.floor(remainingMs(timing.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(timing) },
        (db, deliver) => writeConsent(db, services, timing, deliver, id, me, update));`,
  `      // F's request takes both slots: one for itself and one for its notice, given back when its transaction ends.
      const slotted = R3.has("slots") && !r3who(pool).startsWith("setup");
      if (slotted) { await r3take(); await r3take(); }
      return changeWithin(pool, { ms: Math.floor(remainingMs(timing.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(timing) },
        async (db, deliver) => { try { return await writeConsent(db, services, timing, deliver, id, me, update); } finally { if (slotted) { r3give(); r3give(); } } });`],
];

export default {
  plugins: [{
    name: "r3-faults",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      if (file.endsWith("/src/consent/v3.ts")) {
        const changed = EDITS.reduce((text, [from, to]) => swap(text, from, to), code);
        process.stderr.write(`R3-LOADED ${names.join(",") || "none"}\n`);
        return { code: changed, map: null };
      }
      if (names.includes("latePark") && file.endsWith("/src/pair-lock-harness.ts")) {
        process.stderr.write("R3-LATEPARK\n");
        return { code: swap(swap(code, "    await this.waitBlocked(role, behind, handle);\n",
          "    await this.waitBlocked(role, behind, handle);\n    if (role.name === \"friend\" && !this.r3late) { this.r3late = true; await new Promise((resolve) => setTimeout(resolve, 820)); }\n"),
          "  private readonly held:", "  private r3late = false;\n  private readonly held:"), map: null };
      }
      if (testSource && file.endsWith("/src/calls-keyed-lockcall.test.ts")) {
        process.stderr.write(`R3-TEST ${testSource}\n`);
        return { code: readFileSync(new URL(`./${testSource}.test.txt`, import.meta.url), "utf8"), map: null };
      }
      return undefined;
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
};
