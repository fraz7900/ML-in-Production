// T-053 K2b: a decision names the requests it ended, in its own transaction, and the running server tells the others as after
// a block. The message carries a kind and ids only. What the server reads decides, not the message.
import { setTimeout as delay } from "node:timers/promises";

import type { Pool, PoolClient } from "pg";

import { change, type Delivery } from "../delivery.js";
import { requestUpdated, type RequestRow } from "../friends.js";
import { requestKnownSql } from "../safety/erase/ended.js";
import { tellEnd } from "../talk/end.js";
import type { TalkRow } from "../talk/view.js";

export const ENDED_CHANNEL = "yaarian_requests_ended";
// A PostgreSQL message takes fewer than 8000 bytes.
const IDS_PER_MESSAGE = 100;
const MESSAGE = /^(friend|talk):([\w-]{1,64}(?:,[\w-]{1,64}){0,99})$/;
// The last word of every decision that bars: the server then ends what may not go on without waiting for its next turn.
const DECIDED = "decided";
// Three tries, when the read fails: each may wait 2.5 s for a connection.
const RETRY_PAUSES_MS = [200, 1_000];

/**
 * Said when the transaction commits, friend requests first as a block tells them, then that a decision was taken (the calls
 * come after the requests in a block too). Rolled back: nothing is said.
 */
export async function sayEnded(db: PoolClient, ended: { friend: string[]; talk: string[] }): Promise<void> {
  for (const kind of ["friend", "talk"] as const) {
    for (let at = 0; at < ended[kind].length; at += IDS_PER_MESSAGE) {
      await db.query("SELECT pg_notify($1, $2)",
        [ENDED_CHANNEL, `${kind}:${ended[kind].slice(at, at + IDS_PER_MESSAGE).join(",")}`]);
    }
  }
  await db.query("SELECT pg_notify($1, $2)", [ENDED_CHANNEL, DECIDED]);
}

// `barred` is a side whose account may not be told: it is no longer active. A request still open is not read.
const read = (table: string, from: string, to: string, condition = "") => `
  SELECT r.*, CASE WHEN a.status <> 'active' THEN r.${from} WHEN b.status <> 'active' THEN r.${to} END AS barred
  FROM ${table} r JOIN accounts a ON a.id = r.${from} JOIN accounts b ON b.id = r.${to}
  WHERE r.id = ANY($1) AND r.status <> 'pending' ${condition} ORDER BY r.id`;
const FRIEND_SQL = read("friend_requests", "sender", "recipient", `AND ${requestKnownSql("r")}`);
const TALK_SQL = read("talk_requests", "requester", "recipient");

const tell = (pool: Pool, delivery: Delivery, kind: string, ids: string[]) => change(pool, async (db, deliver) => {
  if (kind === "friend") {
    const { rows } = await db.query<RequestRow & { barred: string | null }>(FRIEND_SQL, [ids]);
    for (const row of rows) requestUpdated(deliver, delivery, { ...row, known: true }, row.barred ?? undefined);
  } else {
    const { rows } = await db.query<TalkRow & { barred: string | null }>(TALK_SQL, [ids]);
    for (const row of rows) tellEnd(deliver, delivery, row, row.barred ?? undefined);
  }
});

// A failed read is tried again: the events of a block do not wait for this pool (F-T-053-257). Nothing was sent by a failed
// try, since events go out after the commit only.
async function retried(work: () => Promise<void>): Promise<void> {
  for (const pause of RETRY_PAUSES_MS) {
    try {
      return await work();
    } catch {
      await delay(pause, undefined, { ref: false });
    }
  }
  await work();
}

/**
 * The server's side: one message after the other, so that the events keep the order in which they were said. `decided`
 * is called for the decision itself. Nothing waits for the returned chain.
 */
export function endedListener(pool: Pool, delivery: Delivery, decided: () => void = () => undefined):
  (message: string) => Promise<void> {
  let last = Promise.resolve();
  return (message) => {
    if (message === DECIDED) return last = last.then(decided);
    const [, kind, ids] = MESSAGE.exec(message) ?? [];
    if (!ids) return last;
    last = last.then(() => retried(() => tell(pool, delivery, kind!, ids.split(",")))).catch(() => delivery.warnDropped());
    return last;
  };
}
