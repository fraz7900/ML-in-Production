// T-056: the file store. Only the receiver of uploads uses it, and the server's list of kinds is empty, so no file is
// stored.
import { createHash } from "node:crypto";

import { MAX_FILE_BYTES, newOpaqueId, UploadKey } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { isBarred } from "../auth/barred.js";
import { lookupSession, type Session } from "../auth/session-lookup.js";
import { lockPairKeys, one, transact } from "../db.js";
import { HttpError, noConnectionWord } from "../http.js";
import { KINDS, type Kind } from "./kinds.js";

const TOTAL_MS = 5_000; // counted from before the connection is asked
const LEAST_LEFT_MS = 500;
const LOCK_WAIT_MS = 1_000;
const MB = 1_048_576;
const LINE_SHARE_PERCENT = 2; // of the total, for one line
const NEARLY_FULL_PERCENT = 80;
export const OTHERS_END_PERCENT = 90; // for a kind that may not use the last tenth

type Room = { total: number; warn: (code: "files_full" | "files_nearly_full") => void };

// A word that cannot be said changes no answer: a saved file stays saved, and a full store stays `files_full`.
export function say(warn: Room["warn"], code: Parameters<Room["warn"]>[0]) {
  try { warn(code); } catch { /* the log is what failed, so nothing can say it */ }
}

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

const NAME = /^[a-z][a-z0-9_]*$/;
const count = (n: number) => Number.isInteger(n) && n >= 1;
// The store's own copy: every value is read once, so that what was checked is what is used. A wrong kind is a
// programmer's mistake: it stops the start and is no answer to a person.
function ownKinds(kinds: readonly Kind[]): readonly Kind[] {
  const own = Array.from(kinds, (kind) => {
    const { name, maxBytes, perDay, lastTenth, parties, rule, use } = kind;
    return Object.freeze({ name, maxBytes, perDay, lastTenth,
      parties: parties.bind(kind), rule: rule.bind(kind), use: use.bind(kind) });
  });
  const wrong = own.some(({ name, maxBytes, perDay }) => !NAME.test(name) || !count(maxBytes) || !count(perDay));
  if (wrong || new Set(own.map(({ name }) => name)).size !== own.length) throw new Error("a kind of file is wrong");
  return own;
}

type SignIn = Pick<Session, "accountId" | "tokenHash">;
// A file under this key came in between: nothing of this transaction is kept.
class Lost extends Error {}

// The people a save concerns besides the owner, as a copy: a kind may hand out one array and change it later.
const others = (ids: readonly string[], owner: string) => [...new Set(ids)].filter((id) => id !== owner).sort();

const late = () => new HttpError(503, "internal");
// Without the `commit` mark: nothing of a refused save is kept.
function plain(error: unknown): never {
  throw error instanceof HttpError ? new HttpError(error.status, error.code, false, error.logCode) : error;
}

// The connection of one attempt, as `transact` gets it. It is let go once, by whoever is first. `close` does not give
// it back: the database rolls back and frees the keys, and a closed connection takes no statement, so a function that
// comes late can neither use it nor commit.
function lend(client: PoolClient) {
  let gone = false;
  const letGo = (destroy?: Error | boolean) => {
    if (gone) return;
    gone = true;
    client.release(destroy);
  };
  // `query` is bound: pg keeps its queue on the object it is called on, and that must be the real client.
  const lent = Object.create(client, {
    query: { writable: true, value: client.query.bind(client) },
    release: { value: letGo },
  }) as PoolClient;
  return { lent, close: () => letGo(true) };
}

// For a new file only. "The line" is this account, or all accounts of its line, closed ones included. `today` has
// this save in it already; the sizes do not have it yet. Says whether the store is nearly full with it.
// The sums are numbers of JavaScript: times 100, they are exact to the byte up to about 85 million MB.
async function withinLimits(db: PoolClient, { kind, key, bytes }: Taken, owner: string, day: string,
  { total, warn }: Room) {
  const { there, today, line, stored } = (await one<{ there: boolean; today: number; line: number; stored: number }>(db, `
    WITH members AS (SELECT id FROM accounts WHERE id = $1 OR line_id = (SELECT line_id FROM accounts WHERE id = $1))
    SELECT (SELECT coalesce(sum(n), 0) FROM file_days
        WHERE owner_id IN (SELECT id FROM members) AND kind = $2 AND day = $3)::float8 AS today,
      (SELECT coalesce(sum(size), 0) FROM files WHERE owner_id IN (SELECT id FROM members))::float8 AS line,
      (SELECT coalesce(sum(size), 0) FROM files)::float8 AS stored,
      EXISTS (SELECT 1 FROM files WHERE owner_id = $1 AND kind = $2 AND upload_key = $4) AS there`,
  [owner, kind.name, day, key]))!;
  // In the same look as the sums: a file under this key is in them, and nothing is judged or said against it.
  if (there) throw new Lost();
  if (today > kind.perDay || (line + bytes.length) * 100 > total * LINE_SHARE_PERCENT) {
    throw new HttpError(429, "rate_limited");
  }
  const used = (stored + bytes.length) * 100;
  if (used > total * (kind.lastTenth ? 100 : OTHERS_END_PERCENT)) {
    say(warn, "files_full");
    throw new HttpError(503, "files_full");
  }
  return used >= total * NEARLY_FULL_PERCENT;
}

// One transaction. `again` is the second look after `Lost`: it decides anew and writes nothing.
async function save(db: PoolClient, taken: Taken,
  { accountId: owner, tokenHash }: SignIn, again: boolean, room: Room): Promise<{ id: string; nearlyFull?: boolean }> {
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
  let named: string[] = [];
  try {
    named = others(await kind.parties(db, owner, target), owner);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  // More than one other is refused below, so no key of theirs is taken: a refused save must not wait for them.
  await lockPairKeys(db, named.length > 1 ? [owner] : [owner, ...named], "shared");

  // The decision: everything is read anew under the keys.
  const session = await lookupSession(db, tokenHash);
  if (!session || session.accountId !== owner || session.status === "closed") {
    throw new HttpError(401, "unauthorized");
  }
  if (isBarred(session)) throw new HttpError(403, "suspended");
  const now = others(await kind.parties(db, owner, target), owner);
  if (now.join() !== named.join()) throw new HttpError(404, "not_found");
  // There is a pair key for two people only: a third would go unguarded.
  if (named.length > 1) throw new HttpError(503, "internal");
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
    return { id: found.id };
  }
  // The file of a known key is gone: the same request once more saves it anew.
  if (repeat) throw new HttpError(503, "internal");
  const nearlyFull = await withinLimits(db, taken, owner, day, room);
  const { rowCount } = await db.query(`INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, kind, upload_key) DO NOTHING`,
  [id, owner, kind.name, key, digest, bytes.length]);
  if (!rowCount) throw new Lost();
  return { id, nearlyFull };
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
    // The row first, and only then the judgement: a statement that waited for the row has judged the clock before.
    const { rowCount } = await db.query(`SELECT 1 FROM files WHERE ${file} FOR UPDATE`, values);
    if (!rowCount) return change.change === "restore" ? "gone" : "no_file";
    if ((await db.query(`UPDATE files SET ${set}`, values)).rowCount) return "set";
    if (change.change !== "restore") return "stood";
    const found = await one<{ due: boolean }>(db, `SELECT ${DUE} AS due FROM files WHERE ${file}`, values);
    return found!.due ? "gone" : "stood";
  } catch {
    throw new HttpError(503, "internal");
  }
}

export function createFileStore({ pool, kinds: given = KINDS, maxTotalMb, warn }: {
  pool: Pool; kinds?: readonly Kind[]; maxTotalMb: number; warn: Room["warn"];
}) {
  const kinds = ownKinds(given);
  if (!(Number.isFinite(maxTotalMb) && maxTotalMb > 0)) throw new Error("the total for files is wrong");
  const room: Room = { total: maxTotalMb * MB, warn };
  const takenBy = new WeakMap<Held, Taken>();
  return {
    /** Refuses before the database is asked. */
    take(kindName: string, { target, key, bytes }: { target: string; key: string; bytes: Buffer }): Held {
      const kind = kinds.find(({ name }) => name === kindName);
      if (!kind) throw new HttpError(404, "not_found");
      if (bytes.length === 0 || !UploadKey.safeParse(key).success) throw new HttpError(400, "invalid_request");
      // Each limit holds by itself.
      if (bytes.length > MAX_FILE_BYTES || bytes.length > kind.maxBytes) throw new HttpError(413, "bad_request");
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
      const left = () => Math.floor(end - performance.now());
      const taken = takenBy.get(held);
      if (!taken) throw late();
      let close = () => {};
      const attempt = async (again: boolean) => {
        if (left() < LEAST_LEFT_MS) throw late(); // the pool is not asked
        const client = await pool.connect();
        const ms = left();
        if (ms < LEAST_LEFT_MS) {
          client.release();
          throw late();
        }
        const loan = lend(client);
        close = loan.close;
        // `transact` counts from the connection on: it is handed this one, with what is left of the 5 seconds.
        const { id, nearlyFull } = await transact({ connect: async () => loan.lent } as unknown as Pool,
          (db) => save(db, taken, session, again, room).catch(plain), { transactionTimeoutMs: ms });
        // Only now: a save that is rolled back says nothing.
        if (nearlyFull) say(room.warn, "files_nearly_full");
        return id;
      };
      // One end for all of it, also for what no statement's time limit sees: a wait for a connection or in a kind.
      let timer: NodeJS.Timeout | undefined;
      const ended = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          close();
          reject(late());
        }, TOTAL_MS);
      });
      const saved = attempt(false).catch((error: unknown) => {
        if (error instanceof Lost) return attempt(true);
        throw error;
      });
      try {
        return await Promise.race([saved, ended]);
      } catch (error) {
        // Nothing of the database's error goes out: it can show a row, with the key, the digest or content.
        throw error instanceof HttpError ? error : new HttpError(503, "internal", false, noConnectionWord(error));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
