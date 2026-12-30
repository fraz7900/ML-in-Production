// T-056: the file store. Nothing uses it yet: no route imports it, and the server's list of kinds is empty.
import { createHash } from "node:crypto";

import { MAX_FILE_BYTES, UploadKey } from "@yaarian/shared";
import type { Pool } from "pg";

import { HttpError } from "../http.js";
import { KINDS, type Kind } from "./kinds.js";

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

export function createFileStore({ kinds: given = KINDS }: { pool: Pool; kinds?: readonly Kind[] }) {
  const kinds = ownKinds(given);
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
  };
}
