// T-053 K2b: a decision names the requests it ended, in its own transaction, and the running server tells the others as after
// a block. The message carries a kind and ids only. What the server reads decides, not the message.
import type { Pool, PoolClient } from "pg";

import { change, type Delivery } from "../delivery.js";
import { requestUpdated, type RequestRow } from "../friends.js";
import { tellEnd } from "../talk/end.js";
import type { TalkRow } from "../talk/view.js";

export const ENDED_CHANNEL = "yaarian_requests_ended";
// A PostgreSQL message takes fewer than 8000 bytes.
const IDS_PER_MESSAGE = 100;
const MESSAGE = /^(friend|talk):([\w-]{1,64}(?:,[\w-]{1,64}){0,99})$/;

/** Said when the transaction commits, friend requests first as a block tells them. Rolled back: nothing is said. */
export async function sayEnded(db: PoolClient, ended: { friend: string[]; talk: string[] }): Promise<void> {
  for (const kind of ["friend", "talk"] as const) {
    for (let at = 0; at < ended[kind].length; at += IDS_PER_MESSAGE) {
      await db.query("SELECT pg_notify($1, $2)",
        [ENDED_CHANNEL, `${kind}:${ended[kind].slice(at, at + IDS_PER_MESSAGE).join(",")}`]);
    }
  }
}

// `barred` is a side whose account may not be told: it is no longer active. A request still open is not read.
const read = (table: string, from: string, to: string) => `
  SELECT r.*, CASE WHEN a.status <> 'active' THEN r.${from} WHEN b.status <> 'active' THEN r.${to} END AS barred
  FROM ${table} r JOIN accounts a ON a.id = r.${from} JOIN accounts b ON b.id = r.${to}
  WHERE r.id = ANY($1) AND r.status <> 'pending' ORDER BY r.id`;
const FRIEND_SQL = read("friend_requests", "sender", "recipient");
const TALK_SQL = read("talk_requests", "requester", "recipient");

/** The server's side: one message after the other, so that the events keep the order in which they were said. */
export function endedListener(pool: Pool, delivery: Delivery): (message: string) => Promise<void> {
  let last = Promise.resolve();
  return (message) => {
    const [, kind, ids] = MESSAGE.exec(message) ?? [];
    if (!ids) return last;
    last = last.then(() => change(pool, async (db, deliver) => {
      if (kind === "friend") {
        const { rows } = await db.query<RequestRow & { barred: string | null }>(FRIEND_SQL, [ids.split(",")]);
        for (const row of rows) requestUpdated(deliver, delivery, row, row.barred ?? undefined);
      } else {
        const { rows } = await db.query<TalkRow & { barred: string | null }>(TALK_SQL, [ids.split(",")]);
        for (const row of rows) tellEnd(deliver, delivery, row, row.barred ?? undefined);
      }
    })).catch(() => delivery.warnDropped());
    return last;
  };
}
