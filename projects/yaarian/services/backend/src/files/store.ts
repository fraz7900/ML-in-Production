// T-056: the file store. Nothing uses it yet: no route imports it, and the server's list of kinds is empty.
import { createHash } from "node:crypto";

import { MAX_FILE_BYTES, newOpaqueId, UploadKey } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { isBarred } from "../auth/barred.js";
import { lookupSession, type Session } from "../auth/session-lookup.js";
import { lockPairKeys, one, transact } from "../db.js";
import { HttpError } from "../http.js";
import { KINDS, type Kind } from "./kinds.js";

const TOTAL_MS = 5_000; // counted from before the connection is asked
const LEAST_LEFT_MS = 500;
const LOCK_WAIT_MS = 1_000;
const MB = 1_048_576;
const LINE_SHARE_PERCENT = 2; // of the total, for one line
const NEARLY_FULL_PERCENT = 80;
const OTHERS_END_PERCENT = 90; // for a kind that may not use the last tenth

type Room = { total: number; warn: (code: "files_full" | "files_nearly_full") => void };

declare const TAKEN: unique symbol;
/** A file that `take` has checked. It shows nothing of itself, and only the store that made it knows it. */
export interface Held { readonly [TAKEN]: true }

interface Taken { kind: Kind; target: string; key: string; bytes: Buffer; digest: string }

// SHA-256 with each part behind its length, so that no other parts give the same input.
function digestOf(...parts: Buffer[]): string {
  const hash = createHash("sha256");
  for (const part of parts) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(part.length);
    hash.update(length).update(part);
  }
  return hash.digest("hex");
}

type SignIn = Pick<Session, "accountId" | "tokenHash">;
// A file under this key came in between: nothing of this transaction is kept.
class Lost extends Error {}

const people = (ids: readonly string[]) => [...new Set(ids)].sort().join();

// For a new file only. "The line" is this account, or all accounts of its line, closed ones included. `today` has
// this save in it already; the sizes do not have it yet.
async function withinLimits(db: PoolClient, { kind, bytes }: Taken, owner: string, day: string, { total, warn }: Room) {
  const { today, line, stored } = (await one<{ today: number; line: number; stored: number }>(db, `
    WITH members AS (SELECT id FROM accounts WHERE id = $1 OR line_id = (SELECT line_id FROM accounts WHERE id = $1))
    SELECT (SELECT coalesce(sum(n), 0) FROM file_days
        WHERE owner_id IN (SELECT id FROM members) AND kind = $2 AND day = $3)::float8 AS today,
      (SELECT coalesce(sum(size), 0) FROM files WHERE owner_id IN (SELECT id FROM members))::float8 AS line,
      (SELECT coalesce(sum(size), 0) FROM files)::float8 AS stored`, [owner, kind.name, day]))!;
  if (today > kind.perDay || (line + bytes.length) * 100 > total * LINE_SHARE_PERCENT) {
    throw new HttpError(429, "rate_limited");
  }
  const used = (stored + bytes.length) * 100;
  if (used > total * (kind.lastTenth ? 100 : OTHERS_END_PERCENT)) {
    warn("files_full");
    throw new HttpError(503, "files_full");
  }
  if (used >= total * NEARLY_FULL_PERCENT) warn("files_nearly_full");
}

// One transaction. `again` is the second look after `Lost`: it decides anew and writes nothing.
async function save(db: PoolClient, taken: Taken,
  { accountId: owner, tokenHash }: SignIn, again: boolean, room: Room): Promise<string> {
  const { kind, target, key, bytes, digest } = taken;
  const find = () => one<{ id: string; digest: string }>(db,
    "SELECT id, digest FROM files WHERE owner_id = $1 AND kind = $2 AND upload_key = $3", [owner, kind.name, key]);
  await db.query(`SET LOCAL lock_timeout = ${LOCK_WAIT_MS}`);
  // Without a lock, so only a hint: a known key is not written again. Nothing is answered before the decision.
  const repeat = again || await find() !== undefined;
  const id = newOpaqueId("fil");
  if (!repeat) await db.query("INSERT INTO file_bytes (file_id, bytes) VALUES ($1, $2)", [id, bytes]);

  // The same keys, in the same order and mode, as for a message on its way: `keyedActiveFriendship` (friends.ts).
  // A refusal of this first call would answer ahead of the sign-in: no other person's key is taken then.
  let parties: readonly string[] = [];
  try {
    parties = await kind.parties(db, owner, target);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  await lockPairKeys(db, [owner, ...parties], "shared");

  // The decision: everything is read anew under the keys.
  const session = await lookupSession(db, tokenHash);
  if (!session || session.accountId !== owner || session.status === "closed") {
    throw new HttpError(401, "unauthorized");
  }
  if (isBarred(session)) throw new HttpError(403, "suspended");
  if (people(await kind.parties(db, owner, target)) !== people(parties)) throw new HttpError(404, "not_found");
  await kind.rule(db, owner, target);

  let day = "";
  if (!repeat) {
    await kind.use(db, owner, target, id);
    // The day this save was counted under, as text: the sum below asks for this day, not for the clock's.
    ({ day } = (await one<{ day: string }>(db, `INSERT INTO file_days (owner_id, kind, day, n)
      VALUES ($1, $2, (statement_timestamp() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT (owner_id, kind, day) DO UPDATE SET n = file_days.n + 1 RETURNING day::text`, [owner, kind.name]))!);
  }
  const found = await find();
  if (found) {
    if (!repeat) throw new Lost();
    if (found.digest !== digest) throw new HttpError(409, "conflict");
    return found.id;
  }
  // The file of a known key is gone: the same request once more saves it anew.
  if (repeat) throw new HttpError(503, "internal");
  await withinLimits(db, taken, owner, day, room);
  const { rowCount } = await db.query(`INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, kind, upload_key) DO NOTHING`,
  [id, owner, kind.name, key, digest, bytes.length]);
  if (!rowCount) throw new Lost();
  return id;
}

export type Change = { change: "remove" | "replace"; owner: string } | { change: "takeDown" | "restore" };
export type Marked = "set" | "stood" | "no_file" | "gone";

const COLUMN_OF = { remove: "removed_at", replace: "replaced_at", takeDown: "taken_down_at" } as const;
// A deadline that has come: removed or replaced 48 hours ago, or taken down 72 hours ago. The earliest counts.
const DUE = `(coalesce(LEAST(removed_at, replaced_at) <= clock_timestamp() - interval '48 hours', false)
  OR coalesce(taken_down_at <= clock_timestamp() - interval '72 hours', false))`;

/** Sets one mark, by the database's clock, in the caller's transaction, or empties a takedown, and says what it
 * found. A mark that stands keeps its time. Remove and replace reach only the named owner's file. */
export async function mark(db: PoolClient, fileId: string, change: Change): Promise<Marked> {
  const owned = change.change === "remove" || change.change === "replace";
  const file = owned ? "id = $1 AND owner_id = $2" : "id = $1";
  const values = owned ? [fileId, change.owner] : [fileId];
  const set = change.change === "restore"
    ? `taken_down_at = NULL WHERE ${file} AND taken_down_at IS NOT NULL AND NOT ${DUE}`
    : `${COLUMN_OF[change.change]} = clock_timestamp() WHERE ${file} AND ${COLUMN_OF[change.change]} IS NULL`;
  try {
    if ((await db.query(`UPDATE files SET ${set}`, values)).rowCount) return "set";
    const found = await one<{ due: boolean }>(db, `SELECT ${DUE} AS due FROM files WHERE ${file}`, values);
    if (change.change === "restore") return !found || found.due ? "gone" : "stood";
    return found ? "stood" : "no_file";
  } catch {
    throw new HttpError(503, "internal");
  }
}

export function createFileStore({ pool, kinds = KINDS, maxTotalMb, warn }: {
  pool: Pool; kinds?: readonly Kind[]; maxTotalMb: number; warn: Room["warn"];
}) {
  const room: Room = { total: maxTotalMb * MB, warn };
  const takenBy = new WeakMap<Held, Taken>();
  return {
    /** Refuses before the database is asked. */
    take(kindName: string, { target, key, bytes }: { target: string; key: string; bytes: Buffer }): Held {
      const kind = kinds.find(({ name }) => name === kindName);
      if (!kind) throw new HttpError(404, "not_found");
      if (bytes.length === 0 || !UploadKey.safeParse(key).success) throw new HttpError(400, "invalid_request");
      if (bytes.length > Math.min(kind.maxBytes, MAX_FILE_BYTES)) throw new HttpError(413, "bad_request");
      // A copy: the caller cannot change what was checked and digested. The target goes in as its UTF-16 units,
      // because UTF-8 turns different broken strings into the same bytes.
      const copy = Buffer.from(bytes);
      const digest = digestOf(Buffer.from(kind.name), Buffer.from(target, "utf16le"), copy);
      const held = Object.freeze({}) as Held;
      takenBy.set(held, { kind, target, key, bytes: copy, digest });
      return held;
    },
    /** Saves once and whole, and gives the file's id. Only an HttpError with a fixed code comes out of it. */
    async keep(held: Held, session: SignIn): Promise<string> {
      const end = performance.now() + TOTAL_MS;
      const taken = takenBy.get(held);
      if (!taken) throw new HttpError(503, "internal");
      const attempt = async (again: boolean) => {
        const client = await pool.connect();
        const left = Math.floor(end - performance.now());
        if (left < LEAST_LEFT_MS) {
          client.release();
          throw new HttpError(503, "internal");
        }
        // `transact` counts from the connection on: it is handed this one, with what is left of the 5 seconds.
        return transact({ connect: async () => client } as unknown as Pool,
          (db) => save(db, taken, session, again, room), { transactionTimeoutMs: left });
      };
      try {
        return await attempt(false).catch((error: unknown) => {
          if (error instanceof Lost) return attempt(true);
          throw error;
        });
      } catch (error) {
        // Nothing of the database's error goes out: it can show a row, with the key, the digest or content.
        if (error instanceof HttpError) throw new HttpError(error.status, error.code, false, error.logCode);
        throw new HttpError(503, "internal");
      }
    },
  };
}
