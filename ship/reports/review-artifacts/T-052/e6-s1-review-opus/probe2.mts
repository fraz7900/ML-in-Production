// Opus review of T-052 S1: the questions of S2 to S6 put to the map, and a linked invitation code against the count.
import { eraseMap } from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";
import { createInvitation, deleteExpiredInvitations } from "../../projects/yaarian/services/backend/src/auth/invitations.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const steps = ["chat", "profile", "consent", "calls", "requests", "final", "closing", "receipts", "practice", "bar-lift"];
for (const step of steps) {
  const rows = Object.entries(eraseMap).filter(([, e]) => e.disposition === "goes" && e.emptiedBy === step).map(([t]) => t);
  const naive = Object.entries(eraseMap).flatMap(([t, e]) => e.columns.filter((c) => c[4] === step).flatMap((c) => c[0].map((n) => `${t}.${n}`)));
  const inherited = Object.entries(eraseMap).flatMap(([t, e]) => e.disposition === "stays" && e.emptiedBy === step
    ? e.columns.filter((c) => c[4] === undefined && ["emptied", "reset"].includes(c[1])).flatMap((c) => c[0].map((n) => `${t}.${n}`)) : []);
  console.log(`${step}: rows of [${rows}]; columns with this step [${naive}]; only by the rule in the test [${inherited}]`);
}
const entries = Object.entries(eraseMap);
console.log("counted but not 'goes':", entries.filter(([, e]) => e.countBeforeFinish && e.disposition !== "goes").map(([t]) => t));
console.log("'goes' but not counted:", entries.filter(([, e]) => !e.countBeforeFinish && e.disposition === "goes").map(([t]) => t));
console.log("tables with countExemption:", entries.filter(([, e]) => e.countExemption !== undefined).map(([t]) => t));
console.log("foreign keys whose word differs from their table's:", entries.flatMap(([t, e]) => Object.entries(e.foreignKeys ?? {})
  .filter(([, f]) => f[1] !== e.disposition).map(([k]) => `${t}.${k}`)));

const suite = await isolatedDatabase();
try {
  const d = "acct_000000000000000000000001";
  await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, closed_at, line_id)
    VALUES ($1,'person','2026-12-16',true,'closed',now()-interval '20 days',gen_random_uuid())`, [d]);
  await suite.pool.query("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now()-interval '20 days', now()+interval '10 days')", [d]);
  // Staff make the 14-day linked code (staff/menu.ts INVITE_DAYS) on day 20 after the deletion.
  await createInvitation(suite.pool, 14 * 86_400, d);
  await deleteExpiredInvitations(suite.pool);
  const { rows } = await suite.pool.query(`SELECT e.due_at::date AS due, (i.expires_at + interval '24 hours')::date AS code_row_goes,
    i.expires_at + interval '24 hours' > e.due_at AS after_due FROM invitations i JOIN account_erasures e ON e.account_id = i.after_account_id`);
  console.log("linked code against the promised day:", JSON.stringify(rows));
} finally {
  await suite.close();
}
