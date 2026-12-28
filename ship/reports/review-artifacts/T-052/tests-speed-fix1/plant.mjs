// Reviewer's faults for T-052 tests-speed. Works only on the two scratch copies (base = old tests, head = new tests).
// Each fault is off unless its name is in PLANT (comma separated).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EDITS = [
  ["staff/decide.ts", `import { sayEnded } from "./tell.js";`, `import { sayEnded } from "./tell.js";
import { plant, nap } from "../plant.js";
let decisions = 0;`],
  ["staff/decide.ts", `  let wrote = false;
  try {
    return await change(services.pool, async (db, deliver) => {
      const decision = await work(db, deliver);
      wrote = decision.answer === "done";`, `  let wrote = false;
  let late = false;
  const began = Date.now();
  const nth = ++decisions;
  try {
    return await change(services.pool, async (db, deliver) => {
      if (plant("slowWork") && nth === 1) { await db.query("SELECT 1"); await nap(2_200); }
      const decision = await work(db, deliver);
      if (plant("slowEnd") && nth === 1) await nap(2_200);
      late = Date.now() - began >= DECISION_BUDGET_MS;
      wrote = decision.answer === "done";`],
  ["staff/decide.ts", `    if (error instanceof EndPassed) return { answer: "bad_end" };`,
    `    if (error instanceof EndPassed) return { answer: "bad_end" };
    if (plant("lateDone") && late) return { answer: "done" };`],
  ["staff/decide.ts", `const onAccount = (services: DecisionServices, { accountId, expected, refuses, write }: Change) =>
  decide(services, async (db) => {`, `const onAccount = async (services: DecisionServices, { accountId, expected, refuses, write }: Change): Promise<Decision> =>
  plant("oddDone") && (await one<{ odd: number }>(services.pool, "SELECT lock_seq % 2 AS odd FROM accounts WHERE id = $1", [accountId]))?.odd === 1
    ? { answer: "done" } : decide(services, async (db) => {`],

  ["staff/read.ts", `import { writeStaffLog } from "./store.js";`, `import { writeStaffLog } from "./store.js";
import { plant } from "../plant.js";`],
  ["staff/read.ts", `    const rows = (await db.query<{
      accountId: string; handle: string | null; status: string; until: Date | null; reason: string | null;`,
  `    if (plant("sleep1")) await db.query("SELECT pg_sleep(1)");
    if (plant("sleep3")) await db.query("SELECT pg_sleep(3)");
    if (plant("quadratic")) await db.query(\`WITH a AS MATERIALIZED (SELECT id FROM accounts LIMIT 3000)
      SELECT count(*) FROM a x JOIN a y ON x.id < y.id\`);
    const HEAVY = "SELECT sum((SELECT count(*) FROM blocks WHERE blocker <> n::text)) FROM generate_series(1, 100) n";
    if (plant("heavySeen")) await db.query(HEAVY);
    if (plant("heavyComment")) await db.query(\`/* a look */ \${HEAVY}\`);
    const rows = (await db.query<{
      accountId: string; handle: string | null; status: string; until: Date | null; reason: string | null;`],

  ["staff/codes.ts", `export async function makeInvitation(`, `export async function makeInvitationReal(`],

  ["admission.ts", `import { budgetExpired,`, `import { plant } from "./plant.js";
import { budgetExpired,`],
  ["admission.ts", `    const release = () => {
`, `    const release = () => {
      if (plant("noSlot")) return;
      if (plant("lateSlot")) { setTimeout(giveBack, 200); return; }
      giveBack();
    };
    const giveBack = () => {
`],

  ["consent/v3.ts", `import { warmedProjection, warmedSql, warmupArgs } from "./warmup.js";`,
    `import { warmedProjection, warmedSql, warmupArgs } from "./warmup.js";
import { plant, nap } from "../plant.js";
const looked = new WeakSet<Pool>();
// Waits, without a lock, for as long as the friend's request of the same suite is blocked: what the test is there to find.
async function friendDone(db: PoolClient) {
  for (let n = 0; n < 60; n++) {
    if (!await one(db, \`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
      AND application_name = replace(current_setting('application_name'), 'viewer', 'friend') AND pid <> pg_backend_pid()\`)) return;
    await nap(20);
  }
}`],
  ["consent/v3.ts", `async function readReply(db: PoolClient, services: Services, request: PairRequest, writer: string) {
`, `async function readReply(db: PoolClient, services: Services, request: PairRequest, writer: string) {
  const first = !looked.has(services.pool);
  looked.add(services.pool);
  if (plant("waitAlways") || (plant("waitFirst") && first)) await friendDone(db);
  if (plant("lockMint")) await db.query("SELECT 1 FROM calls WHERE state = 'accepted' AND $1 IN (caller, callee) FOR SHARE", [request.scope.friend]);
  if (plant("lockRow")) await db.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR SHARE",
    [request.scope.friendshipId, request.scope.friend]);
`],

  ["delivery.ts", `import { HttpError } from "./http.js";`, `import { HttpError } from "./http.js";
import { plant } from "./plant.js";
const lastRing = new Map<string, EventBody>();
let again = false;`],
  ["delivery.ts", `    echo?: OrderedConsentOffer): Promise<void> {
`, `    echo?: OrderedConsentOffer): Promise<void> {
    if (plant("ear") && !again) {
      const later = (repeat: EventBody) => setTimeout(() => { again = true; void this.event(accounts, repeat).finally(() => { again = false; }); }, 1_500);
      if (body.type === "call.ringing") for (const one of accounts) lastRing.set(one, body);
      if (body.type === "call.ended") later(body);
      const ring = lastRing.get(accounts[0]!);
      if (body.type === "call.cancelled" && ring) later(ring);
      if (body.type === "call.declined") body = { type: "call.ended", callId: body.callId, reason: "ended" };
    }
`],

  // Implementer's faults for fix pass 1: a mint 1.5 s slow; V's first v3 look 1.2 s slow, alone or with its idle twin;
  // a clearing of the tables that takes 13 s, over the pool's 12 s and under the new 25 s.
  ["rooms/routes.ts", `    await rate.check("tokens", me);
`, `    await rate.check("tokens", me);
    if (plant("slowMint")) await nap(1_500);
`],
  ["rooms/routes.ts", `import { isStaleRoom, pendingProvisioning,`, `import { plant, nap } from "../plant.js";
import { isStaleRoom, pendingProvisioning,`],
  ["consent/v3.ts", `      const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
      return inBudget(pool, timing, async (db) =>`, `      const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
      const who = (pool as unknown as { options?: { application_name?: string } }).options?.application_name ?? "";
      const nth = (gets.get(who) ?? 0) + 1;
      gets.set(who, nth);
      const vFirst = who.startsWith("t029_viewer") && nth === 1;
      // The idle role's first look is the twin made at the start of the test; its second is the first try's twin.
      const twinOfFirst = who.startsWith("t029_idle") && nth === 2;
      if ((plant("slowV") && vFirst) || (plant("slowSpell") && (vFirst || twinOfFirst))) await nap(1_200);
      return inBudget(pool, timing, async (db) =>`],
  ["consent/v3.ts", `export function registerConsentV3(`, `const gets = new Map<string, number>();

export function registerConsentV3(`],
  ["test-db.ts", `    await migrate(pool);
`, `    await migrate(pool);
    if ((process.env.PLANT ?? "").split(",").includes("slowClear")) {
      await pool.query(\`CREATE FUNCTION slow_clear() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(13); RETURN NULL; END'\`);
      await pool.query("CREATE TRIGGER slow_clear BEFORE TRUNCATE ON invitations FOR EACH STATEMENT EXECUTE FUNCTION slow_clear()");
    }
`],
];

const PLANT = `export const plant = (name: string): boolean => (process.env.PLANT ?? "").split(",").includes(name);
export const nap = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
`;
const LEAK = `
export async function makeInvitation(...args: Parameters<typeof makeInvitationReal>): ReturnType<typeof makeInvitationReal> {
  if (plant("leak") || plant("hold20")) {
    const own = await args[0].pool.connect();
    await own.query("BEGIN");
    await own.query("SELECT count(*) FROM accounts");
    if (plant("hold20")) setTimeout(() => { void own.query("COMMIT").finally(() => own.release()); }, 20_000);
  }
  return makeInvitationReal(...args);
}
`;

for (const copy of ["old", "new"]) {
  const src = fileURLToPath(new URL(`./${copy}/projects/yaarian/services/backend/src/`, import.meta.url));
  if (process.argv[2] === "broken-build") {
    const index = `${src}index.ts`;
    writeFileSync(index, `${readFileSync(index, "utf8")}\nexport const broken: number = "not a number";\n`);
    if (copy === "old") {
      const test = `${src}build.test.ts`;
      const text = readFileSync(test, "utf8");
      if (!text.includes("}, 15 * 60_000);")) throw new Error("no 15 minutes");
      writeFileSync(test, text.replace("}, 15 * 60_000);", "}, 75_000);"));
    }
    continue;
  }
  writeFileSync(`${src}plant.ts`, PLANT);
  const files = new Map();
  for (const [file, from, to] of EDITS) {
    const text = files.get(file) ?? readFileSync(src + file, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${copy} ${file}: ${text.split(from).length - 1} places for ${from.slice(0, 60)}`);
    files.set(file, text.replace(from, () => to));
  }
  for (const [file, text] of files) {
    writeFileSync(src + file, file === "staff/codes.ts" ? `import { plant } from "../plant.js";\n${text}${LEAK}` : text);
  }
}
console.log("planted");
