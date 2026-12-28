// Round 2 reviewer's faults, on the three scratch copies only (base 92439e08, old 6526c6aa, new 170d4a30).
// EDITS of round 1 and of the fix pass come from plant.mjs (copied beside this file, its writing part left out); mine follow.
// A fault is off unless its name is in PLANT (comma separated).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { EDITS, LEAK, PLANT } from "./plant-edits.mjs";

const MINE = [
  // V's look at F's owner row without a lock: SKIP LOCKED gives no row while somebody holds it; tried again for 1.3 s.
  ["consent/v3.ts", `  const first = !looked.has(services.pool);
`, `  const nthLook = (looks.get(services.pool) ?? 0) + 1;
  looks.set(services.pool, nthLook);
  if (plant("waitTwice") && nthLook <= 2) await friendDone(db);
  if (plant("rowAlways")) await rowFree(db, request.scope);
  // Like a breaker: a pool that once met the held row and waited in vain does not wait again.
  if (plant("rowOnce") && !met.has(services.pool) && await rowFree(db, request.scope)) met.add(services.pool);
  // The same with the call that the parked mint holds.
  if (plant("mintOnce") && !met.has(services.pool) && await callFree(db, request.scope)) met.add(services.pool);
  const first = !looked.has(services.pool);
`],
  ["consent/v3.ts", `const looked = new WeakSet<Pool>();
`, `const looked = new WeakSet<Pool>();
const looks = new WeakMap<Pool, number>();
const met = new WeakSet<Pool>();
async function free(db: PoolClient, sql: string, args: unknown[]): Promise<boolean> {
  let waited = false;
  for (let n = 0; n < 26; n++) {
    if (await one(db, sql, args)) return waited;
    waited = true;
    await nap(50);
  }
  return waited;
}
const rowFree = (db: PoolClient, scope: PairScope) => free(db,
  "SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR SHARE SKIP LOCKED", [scope.friendshipId, scope.friend]);
const callFree = (db: PoolClient, scope: PairScope) => free(db,
  "SELECT 1 FROM calls WHERE state = 'accepted' AND $1 IN (caller, callee) FOR SHARE SKIP LOCKED", [scope.friend]);
`],
  // V's first reply is wrong; with slowSpell it is the reply of a try that is thrown away.
  ["consent/v3.ts", `  const state = await ownState(db, services, request);
`, `  const state = await ownState(db, services, request);
  if (plant("wrongFirst") && first && ((services.pool as unknown as { options: { application_name?: string } }).options.application_name ?? "")
    .startsWith("t029_viewer")) state.warmedUp = !state.warmedUp;
`],
  // The twin of the first try is refused at once, so it gives back one connection less.
  ["consent/v3.ts", `      if ((plant("slowV") && vFirst)`, `      if (plant("twinRefused") && twinOfFirst) throw new HttpError(503, "internal");
      if ((plant("slowV") && vFirst)`],

  // Persons by the parity of their number: a decision that stores and says busy; that says a wrong word; that stores later.
  ["staff/decide.ts", `  plant("oddDone") &&`, `  await planted(services, accountId) ?? (plant("oddDone") &&`],
  ["staff/decide.ts", `    ? { answer: "done" } : decide(services, async (db) => {`, `    ? { answer: "done" as const } : decide(services, async (db) => {`],
  ["staff/decide.ts", `    return { answer: refusal ?? "done", ...successor };
  });
`, `    return { answer: refusal ?? "done", ...successor };
  }));

async function planted(services: DecisionServices, accountId: string): Promise<Decision | undefined> {
  if (!["oddStored", "evenStored", "oddWord", "evenWord", "oddLater", "evenLater"].some(plant)) return undefined;
  const odd = (await one<{ odd: number }>(services.pool, "SELECT lock_seq % 2 AS odd FROM accounts WHERE id = $1", [accountId]))?.odd === 1;
  const store = () => services.pool.query("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [accountId]);
  const mine = (name: string) => plant(\`\${odd ? "odd" : "even"}\${name}\`);
  if (mine("Stored")) { await store(); return { answer: "busy" }; }
  if (mine("Word")) return { answer: "not_stored" };
  if (mine("Later")) { setTimeout(() => { void store(); }, 700); return { answer: "busy" }; }
  return undefined;
}
`],

  // Innocent slowness of the observer, once in the test: it looks at F 1.1 s after V's commit, or sees F parked 0.95 s late.
  ["pair-lock-harness.ts", `import { buildApp } from "./app.js";`, `import { buildApp } from "./app.js";
import { nap, plant } from "./plant.js";
let looksLeft = 1;
let parksLeft = 1;`],
  ["pair-lock-harness.ts", `      if (committed ? await committed() : handle.done) {
`, `      if (committed ? await committed() : handle.done) {
        if (plant("lateLook") && committed && looksLeft-- > 0) await nap(1_100);
`],
  ["pair-lock-harness.ts", `    await this.waitBlocked(role, behind, handle);
    return handle;`, `    await this.waitBlocked(role, behind, handle);
    if (plant("latePark") && role.name === "friend" && parksLeft-- > 0) await nap(980);
    return handle;`],
];

// A test that goes on for 6.5 s after the transaction was left open.
const LEAK2 = LEAK.replace("  return makeInvitationReal", () => `  if (plant("slowTest")) await nap(6_500);\n  return makeInvitationReal`);
if (LEAK2 === LEAK) throw new Error("no place for slowTest");

for (const copy of ["base", "old", "new"]) {
  const src = fileURLToPath(new URL(`./${copy}/projects/yaarian/services/backend/src/`, import.meta.url));
  const files = new Map();
  for (const [file, from, to] of [...EDITS, ...MINE]) {
    const text = files.get(file) ?? readFileSync(src + file, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${copy} ${file}: ${text.split(from).length - 1} places for ${from.slice(0, 70)}`);
    files.set(file, text.replace(from, () => to));
  }
  writeFileSync(`${src}plant.ts`, PLANT);
  for (const [file, text] of files) {
    writeFileSync(src + file, file === "staff/codes.ts" ? `import { nap, plant } from "../plant.js";\n${text}${LEAK2}` : text);
  }
}
console.log("planted");
