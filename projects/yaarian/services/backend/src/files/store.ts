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
// A programmer's mistake: it stops the start and is no answer to a person.
function checkKinds(kinds: readonly Kind[]) {
  const wrong = kinds.some(({ name, maxBytes, perDay }) => !NAME.test(name) || !count(maxBytes) || !count(perDay));
  if (wrong || new Set(kinds.map(({ name }) => name)).size !== kinds.length) throw new Error("a kind of file is wrong");
}

type SignIn = Pick<Session, "accountId" | "tokenHash">;
// A file under this key came in between: nothing of this transaction is kept.
class Lost extends Error {}

const people = (ids: readonly string[]) => [...new Set(ids)].sort().join();

// One transaction. `again` is the second look after `Lost`: it decides anew and writes nothing.
async function save(db: PoolClient, { kind, target, key, bytes, digest }: Taken,
  { accountId: owner, tokenHash }: SignIn, again: boolean): Promise<string> {
  const find = () => one<{ id: string; digest: string }>(db,
    "SELECT id, digest FROM files WHERE owner_id = $1 AND kind = $2 AND upload_key = $3", [owner, kind.name, key]);
  await db.query(`SET LOCAL lock_timeout = ${LOCK_WAIT_MS}`);
  // Without a lock, so only a hint: a known key is not written again. Nothing is answered before the decision.
  const repeat = again || await find() !== undefined;
  const id = newOpaqueId("fil");
  if (!repeat) await db.query("INSERT INTO file_bytes (file_id, bytes) VALUES ($1, $2)", [id, bytes]);

  // The same keys, in the same order and mode, as for a message on its way: `keyedActiveFriendship` (friends.ts).
  const parties = await kind.parties(db, owner, target);
  await lockPairKeys(db, [owner, ...parties], "shared");

  // The decision: everything is read anew under the keys.
  const session = await lookupSession(db, tokenHash);
  if (!session || session.accountId !== owner || session.status === "closed") {
    throw new HttpError(401, "unauthorized");
  }
  if (isBarred(session)) throw new HttpError(403, "suspended");
  if (people(await kind.parties(db, owner, target)) !== people(parties)) throw new HttpError(404, "not_found");
  await kind.rule(db, owner, target);

  if (!repeat) {
    await kind.use(db, owner, target, id);
    await db.query(`INSERT INTO file_days (owner_id, kind, day, n)
      VALUES ($1, $2, (statement_timestamp() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT (owner_id, kind, day) DO UPDATE SET n = file_days.n + 1`, [owner, kind.name]);
  }
  const found = await find();
  if (found) {
    if (!repeat) throw new Lost();
    if (found.digest !== digest) throw new HttpError(409, "conflict");
    return found.id;
  }
  // The file of a known key is gone: the same request once more saves it anew.
  if (repeat) throw new HttpError(503, "internal");
  const { rowCount } = await db.query(`INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, kind, upload_key) DO NOTHING`,
  [id, owner, kind.name, key, digest, bytes.length]);
  if (!rowCount) throw new Lost();
  return id;
}

export function createFileStore({ pool, kinds = KINDS }: { pool: Pool; kinds?: readonly Kind[] }) {
  checkKinds(kinds);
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
          (db) => save(db, taken, session, again), { transactionTimeoutMs: left });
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
