// PR #145 D-203 Opus delta: scan-evasion probes against lock-sites.ts at head 2a6e417.
// Run (Node 24 type stripping), from the PR worktree's projects/yaarian/services/backend:
//   node pr145-d203-opus-evasions.mts "$PWD/src"
// Each probe mutates the real sources IN MEMORY only and reports whether S0-1 / S0-8 flags it.
// "MISSED" on a probe that really takes the forbidden lock is an evasion.
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SRC = process.argv[2]!.replace(/\/?$/, "/");
const { s0Violations } = await import(pathToFileURL(`${SRC}lock-sites.ts`).href);
const production = () => new Map<string, string>(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

const GRANT = '"SELECT * FROM calls WHERE id = $1 FOR UPDATE"';
const KEYS = 'await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");';

function probe(name: string, file: string, anchor: string, replacement: string, rule: string): boolean {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(anchor, () => replacement);
  if (changed === original) throw new Error(`anchor not found: ${name}`);
  const base = s0Violations(sources).filter((v: { rule: string }) => v.rule.startsWith(rule));
  const found = s0Violations(new Map(sources).set(file, changed)).filter((v: { rule: string }) => v.rule.startsWith(rule));
  const caught = found.length > base.length;
  console.log(`${caught ? "caught" : "MISSED"}  ${rule}  ${name}`);
  return caught;
}

console.log(`baseline: ${s0Violations(production()).length} violations on real sources`);
// S0-8 on calls (grant site in calls/routes.ts)
probe("CTE with FOR SHARE inside", "calls/routes.ts", GRANT, '"WITH c AS (SELECT * FROM calls WHERE id = $1 FOR SHARE) SELECT * FROM c"', "S0-8");
probe("subquery with FOR SHARE inside", "calls/routes.ts", GRANT, '"SELECT * FROM (SELECT * FROM calls WHERE id = $1 FOR SHARE) x"', "S0-8");
probe("NOWAIT suffix", "calls/routes.ts", GRANT, '"SELECT * FROM calls WHERE id = $1 FOR SHARE NOWAIT"', "S0-8");
probe("SKIP LOCKED suffix with OF", "calls/routes.ts", GRANT, '"SELECT c.* FROM calls c WHERE c.id = $1 FOR KEY SHARE OF c SKIP LOCKED"', "S0-8");
probe("split by + concatenation", "calls/routes.ts", GRANT, '"SELECT * FROM " + "calls WHERE id = $1 FOR SHARE"', "S0-8");
probe("template interpolation of the table name", "calls/routes.ts", GRANT, '`SELECT * FROM ${"calls"} WHERE id = $1 FOR SHARE`', "S0-8");
probe("schema-qualified public.calls", "calls/routes.ts", GRANT, '"SELECT * FROM public.calls WHERE id = $1 FOR SHARE"', "S0-8");
probe("comma join FROM friendships f, calls c ... OF c", "calls/routes.ts", GRANT, '"SELECT c.* FROM friendships f, calls c WHERE c.id = $1 FOR SHARE OF c"', "S0-8");
probe("FROM ONLY calls", "calls/routes.ts", GRANT, '"SELECT * FROM ONLY calls WHERE id = $1 FOR SHARE"', "S0-8");
// S0-1 on accounts (after real pair keys in consent/off.ts, not lockAccounts)
probe("plain FOR UPDATE on accounts (control)", "consent/off.ts", KEYS, `${KEYS}\n  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [friendship.account_b]);`, "S0-1");
probe("schema-qualified public.accounts", "consent/off.ts", KEYS, `${KEYS}\n  await db.query("SELECT 1 FROM public.accounts WHERE id = $1 FOR UPDATE", [friendship.account_b]);`, "S0-1");
probe("split by + concatenation (accounts)", "consent/off.ts", KEYS, `${KEYS}\n  await db.query("SELECT 1 FROM " + "accounts WHERE id = $1 FOR UPDATE", [friendship.account_b]);`, "S0-1");
probe("comma join accounts a ... OF a", "consent/off.ts", KEYS, `${KEYS}\n  await db.query("SELECT 1 FROM friendships f, accounts a WHERE a.id = f.account_b AND f.id = $1 FOR UPDATE OF a", [friendship.id]);`, "S0-1");
probe("CTE FOR UPDATE inside (accounts)", "consent/off.ts", KEYS, `${KEYS}\n  await db.query("WITH a AS (SELECT id FROM accounts WHERE id = $1 FOR UPDATE) SELECT 1 FROM a", [friendship.account_b]);`, "S0-1");
// Own-row exception in PUT /v1/me/call-settings: is the lock really bound to the requester?
const OWN = 'const own = await one<{ status: string }>(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);';
probe("own row bound to [friend] (control)", "consent/routes.ts", OWN, OWN.replace("[me]", "[friend]"), "S0-1");
probe("own row with `me` shadowed by a block-scoped rebinding", "consent/routes.ts", OWN,
  `let own: { status: string } | undefined;\n      for (const me of [settings.targetAccount]) own = await one<{ status: string }>(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);`, "S0-1");
