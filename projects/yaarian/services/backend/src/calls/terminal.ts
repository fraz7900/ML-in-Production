// The terminal call path of docs/lock-coupling-design.md section 3 (T-029 S3a): a repeated end, or any action on an ended, expired,
// declined or cancelled call, takes the call row FOR UPDATE and nothing else. It may wait for cleanRoom (which holds that row), but it
// holds no pair key, so no membership transition or chat queues behind it. The terminal states never change back, so a plain read
// decides the path and one statement under the lock rechecks it.
import type { CallAction } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one, readAccounts, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { pendingProvisioning } from "../rooms/media.js";
import { callKnownSql } from "../safety/erase/ended.js";
import type { CallRow } from "./routes.js";

const TERMINAL = new Set(["ended", "expired", "declined", "cancelled"]);

// A plain read, no lock. A call that does not exist, or that the requester is not a party to, is a 404 as on the keyed path.
export async function isTerminalCall(db: Db, id: string, requester: string): Promise<boolean> {
  const call = await one<Pick<CallRow, "state" | "caller" | "callee"> & { known: boolean }>(db,
    `SELECT c.state, c.caller, c.callee, ${callKnownSql("c", "$2")} AS known FROM calls c WHERE c.id = $1`, [id, requester]);
  if (!call || !call.known || (requester !== call.caller && requester !== call.callee)) throw new HttpError(404, "not_found");
  return TERMINAL.has(call.state);
}

export async function lockTerminalCall(db: PoolClient, id: string): Promise<CallRow | undefined> {
  return one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 AND state IN ('ended','expired','declined','cancelled') FOR UPDATE", [id]);
}

// The replies the keyed path gives for a terminal call, in the same order. Undefined when the row is not terminal after all.
export async function terminalAction(db: PoolClient, id: string, me: string, action: CallAction["action"]): Promise<CallRow | undefined> {
  const call = await lockTerminalCall(db, id);
  if (!call) return undefined;
  if ((await readAccounts(db, me)).get(me)?.status !== "active") throw new HttpError(401, "unauthorized", true);
  if (call.state === "expired") throw new HttpError(409, "ring_expired", true);
  if (call.kind !== "friend" && action !== "end") throw new HttpError(409, "conflict");
  if (action !== "end" && (action === "cancel" ? call.caller : call.callee) !== me) throw new HttpError(404, "not_found");
  if (action === "end" && call.state === "ended") return { ...call, cleanupPending: Boolean(await pendingProvisioning(db, id)) };
  throw new HttpError(409, "conflict");
}
