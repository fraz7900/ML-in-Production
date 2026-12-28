// Question 2: random groups in two worlds. World E is erased step by step, world K keeps the same requests (not due).
// accountUsage must be the same in both after every step, and after what the people do later.
import { accountUsage } from "../../projects/yaarian/services/backend/src/auth/replace.ts";
import { eraseProfileStep } from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.ts";
import { eraseRequestStep } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { finish, newOpaqueId, pool, randomUUID, request, setLine, sql } from "./common.mts";

let seed = Number(process.argv[2] ?? 1);
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
const GROUPS = Number(process.argv[3] ?? 250);
const failures: string[] = [];
let steps = 0; let compared = 0; let usedSeen = 0;

interface Plan { status: string; profile: boolean; used: string; oldAccount: boolean }
async function world(plans: Plan[]) {
  const line = randomUUID();
  const ids: string[] = [];
  for (const [at, plan] of plans.entries()) {
    const id = newOpaqueId("acct");
    // Everybody closed shares one line with account 0, so that `recent` counts several of them.
    const inLine = plan.status === "closed" || at === 0;
    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, status, used, created_at, closed_at, line_id)
      VALUES ($1, $2, '2026-12-16', true, $3, $4, $5, now() - $6 * interval '1 day', CASE WHEN $4 = 'closed' THEN now() - interval '30 days' END, $7)`,
    [id, `h_${id}`, plan.profile, plan.status, plan.used, plan.oldAccount ? 45 : 20, inLine ? line : null]);
    ids.push(id);
  }
  return ids;
}
const usage = (ids: string[]) => Promise.all(ids.map((id) => accountUsage(pool, id)));

await setLine(48);
for (let group = 0; group < GROUPS; group++) {
  const plans: Plan[] = Array.from({ length: 4 }, () => ({
    status: pick(["active", "active", "suspended", "banned", "closed", "closed"]), profile: random() < 0.2,
    used: pick(["no", "no", "no", "answered", "reached"]), oldAccount: random() < 0.3 }));
  const [erased, kept] = [await world(plans), await world(plans)];
  const requests = Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
    const from = Math.floor(random() * 4);
    return { from, to: (from + 1 + Math.floor(random() * 3)) % 4,
      status: pick(["pending", "accepted", "declined", "cancelled", "expired"]), held: random() < 0.3 };
  }).filter((r, at, all) => r.status !== "pending" || !all.slice(0, at).some((o) => o.status === "pending" &&
    new Set([o.from, o.to, r.from, r.to]).size === 2));
  for (const r of requests) {
    await request(erased[r.from]!, erased[r.to]!, r.status, r.held, 49 + random() * 20);
    await request(kept[r.from]!, kept[r.to]!, r.status, r.held, 40);
  }
  const say = (when: string, got: unknown, want: unknown) => {
    compared++;
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      failures.push(`${when} ${JSON.stringify({ plans, requests, got, want })}`);
    }
  };
  const want = await usage(kept);
  usedSeen += want.filter((u) => u.used).length;
  say("before", await usage(erased), want);
  for (let word = await eraseRequestStep(pool); word !== "nothing_due"; word = await eraseRequestStep(pool)) {
    steps++;
    if (word === "try_again") failures.push("try_again with nobody else there");
    say("after a step", await usage(erased), want);
  }
  const left = await sql("SELECT 1 FROM friend_requests WHERE sender = ANY($1)", [erased]);
  if (left.rowCount) failures.push("a due request stayed");
  // Later acts, the same in both worlds.
  for (let act = 0; act < 3; act++) {
    const at = Math.floor(random() * 4);
    const what = pick(["close", "profile", "eraseProfile"]);
    for (const ids of [erased, kept]) {
      const id = ids[at]!;
      if (what === "profile") await sql("UPDATE accounts SET profile_set = true WHERE id = $1 AND status = 'active'", [id]);
      else if (what === "close") {
        await sql(`UPDATE accounts SET status = 'closed', closed_at = now() - interval '30 days',
          line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = $1 AND status <> 'closed'`, [id]);
      } else await eraseProfileStep(pool, id);
    }
    say(`later: ${what} ${at}`, await usage(erased), await usage(kept));
  }
}
console.log(JSON.stringify({ GROUPS, steps, compared, usedSeen }));
await finish(failures);
