// REVIEW PROTOTYPE of t041-s5-design.md section 4 (not product code): the loop, as the design words it.
import { lockCall } from "./routes.js";
import { endLiveCall } from "./end.js";
import type { CallEndKind } from "./routes.js";
import type { Db } from "../db.js";
import { change } from "../delivery.js";
import type { Services } from "../services.js";

export interface MustEnd { id: string; cause: CallEndKind; by: string | null }

// Order of section 2: block, account, restriction, switch, kind.
const QUERY = `
  SELECT c.id, f.cause, CASE WHEN f.cause = 'blocked' THEN f.who END AS by
  FROM calls c CROSS JOIN LATERAL (
    SELECT x.cause, x.who FROM (
      SELECT 1 AS rank, 'blocked' AS cause, blocker AS who FROM blocks WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller)
      UNION ALL SELECT 2, 'staff', id FROM accounts WHERE id IN (c.caller, c.callee) AND (status <> 'active' OR NOT declared_adult)
      UNION ALL SELECT 3, 'staff', account_id FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee) AND kind = c.kind
        AND (restricted_until IS NULL OR restricted_until > clock_timestamp())
      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind <> 'friend' AND NOT COALESCE((SELECT enabled FROM call_kind_switches WHERE kind = c.kind), false)
    ) x ORDER BY x.rank, (x.who = c.caller) DESC LIMIT 1) f
  WHERE c.state IN ('ringing','accepted') AND ($1::text IS NULL OR c.id = $1) AND c.id > $2 ORDER BY c.id LIMIT 25`;

export async function listMustEnd(db: Db, id: string | null = null, after = ""): Promise<MustEnd[]> {
  return (await db.query<MustEnd>(QUERY, [id, after])).rows;
}

export async function mustEndOne(services: Services, id: string): Promise<void> {
  await change(services.pool, async (db, deliver) => {
    await db.query("SET LOCAL lock_timeout = 250");
    const locked = await lockCall(db, id, undefined, true);
    if (!locked) return;
    const [still] = await listMustEnd(db, id);
    if (still) await endLiveCall(db, deliver, services, locked.call, locked.now, { cause: still.cause, by: still.by, closeRoom: "later" });
  });
}

let after = "";
export async function mustEndPass(services: Services, onError: (id: string, error: unknown) => void = () => undefined): Promise<void> {
  const rows = await listMustEnd(services.pool, null, after);
  after = rows.length === 25 ? rows.at(-1)!.id : "";
  for (const { id } of rows) await mustEndOne(services, id).catch((error: unknown) => onError(id, error));
}
