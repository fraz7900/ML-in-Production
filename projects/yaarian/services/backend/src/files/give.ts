// T-056: the one route that gives a file out, to a person who may see it. Everything else is the same 404.
// It is there only with a pool for files, which the server has only with `FILES=on`.
import type { Socket } from "node:net";

import { FileId } from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { Admission, type AdmissionScope } from "../admission.js";
import { deadlineAfter } from "../auth/deadline.js";
import { viewer } from "../auth/routes.js";
import { HttpError, noConnectionWord } from "../http.js";
import type { Services } from "../services.js";
import type { ServedKind } from "./kinds.js";

const PERSON_PLACES = 2;
const SERVER_PLACES = 16;
const PLACE_WAIT_MS = 2_000;
// An answer has this long, and on top the time its size takes at the slowest speed.
const ANSWER_BASE_MS = 3_000;
const LEAST_BYTES_PER_MS = 20; // 20 kB/s

const NAME = /^[a-z][a-z0-9_]*$/;
const TYPE = /^[a-z]+\/[a-z0-9.+-]+$/;
const HEADERS = {
  "x-content-type-options": "nosniff",
  "cache-control": "private, no-store",
  "content-security-policy": "sandbox; default-src 'none'",
  "cross-origin-resource-policy": "same-origin",
  "content-disposition": "attachment",
};

type Row = { kind: string; bytes: Buffer; quota: "own" | "friend" | "stranger" };

// A wrong kind is a programmer's mistake: it stops the start. Names and rules go into the statement as they are.
function statementFor(kinds: readonly ServedKind[]) {
  const types = new Map<string, string>();
  const rules = kinds.map(({ name, type, read }) => {
    const rule = typeof read === "function" ? read("$1", "f") : "";
    if (!NAME.test(name) || !TYPE.test(type) || !rule || types.has(name)) throw new Error("a kind of file is wrong");
    types.set(name, type);
    return `WHEN '${name}' THEN (${rule})`;
  });
  // One statement decides and reads, from one snapshot. `$1` is the viewer, `$2` the file.
  const sql = `SELECT f.kind, b.bytes,
    CASE WHEN f.owner_id = $1 THEN 'own'
      WHEN EXISTS (SELECT 1 FROM friendships s WHERE s.removed_at IS NULL
        AND ((s.account_a = $1 AND s.account_b = f.owner_id) OR (s.account_b = $1 AND s.account_a = f.owner_id)))
      THEN 'friend' ELSE 'stranger' END AS quota
    FROM files f JOIN file_bytes b ON b.file_id = f.id
    WHERE f.id = $2 AND f.removed_at IS NULL AND f.replaced_at IS NULL AND f.taken_down_at IS NULL
      AND EXISTS (SELECT 1 FROM accounts v WHERE v.id = $1 AND v.status = 'active')
      AND ${rules.length ? `CASE f.kind ${rules.join(" ")} ELSE false END` : "false"}`;
  return { sql, types };
}

const watched = new WeakMap<Socket, Set<() => void>>();
/** Aborted once the answer is out or the connection is gone. On older Node 24 releases (seen in the source of 24.12.0,
 * no longer in 24.16.0) an answer that waits behind another gets no `close` of its own when the connection goes, so
 * the connection is watched too, with one listener for all of them. */
function answerOver({ raw: request }: FastifyRequest, response: NodeJS.EventEmitter & { closed: boolean }): AbortSignal {
  const { socket } = request;
  let waiting = watched.get(socket);
  if (!waiting) {
    const ends = waiting = new Set<() => void>();
    watched.set(socket, ends);
    socket.once("close", () => { for (const end of ends) end(); });
  }
  const over = new AbortController();
  const end = () => {
    waiting.delete(end);
    response.off("close", end);
    over.abort();
  };
  waiting.add(end);
  response.once("close", end);
  if (response.closed || socket.destroyed) end();
  return over.signal;
}

export function registerFileGive(app: FastifyInstance, { pool, rate }: Services,
  { files, admit, kinds }: { files: Pool; admit: AdmissionScope; kinds: readonly ServedKind[] }): void {
  const { sql, types } = statementFor(kinds);
  const person = new Admission(PERSON_PLACES), server = new Admission(SERVER_PLACES);
  const viewers = new WeakMap<FastifyRequest, string>();

  async function place(account: string, over: AbortSignal) {
    const deadline = deadlineAfter(PLACE_WAIT_MS);
    const mine = await person.acquire(account, over, deadline);
    try {
      const shared = await server.acquire("server", over, deadline);
      return () => { shared(); mine(); };
    } catch (error) {
      mine();
      throw error;
    }
  }

  async function read(account: string, id: string): Promise<Row | undefined> {
    try {
      return (await files.query<Row>(sql, [account, id])).rows[0];
    } catch (error) {
      // Nothing of the database's error goes out or into the log.
      throw new HttpError(503, "internal", false, noConnectionWord(error));
    }
  }

  // A wildcard, because the router answers a named part over 100 letters itself, before the sign-in and the count.
  // (A broken percent sign stays the framework's 400: that is a broken address, not an id.)
  app.get("/v1/files/*", {
    // Signed in here, so that the account's slot among chat's connections is free again before anything waits.
    onRequest: async (request, reply) => { viewers.set(request, await admit(reply, () => viewer(pool, request))); },
  }, async (request, reply) => {
    const account = viewers.get(request)!;
    await rate.check("fileQuestions", account);
    const id = FileId.safeParse((request.params as { "*": string })["*"]);
    if (!id.success) throw new HttpError(404, "not_found");
    const over = answerOver(request, reply.raw);
    const free = await place(account, over);
    let row: Row | undefined;
    try {
      row = await read(account, id.data);
    } finally {
      // The statement has settled. From here on the place belongs to the answer, whatever that will be, and every
      // answer has its time. A queued answer's time runs already, and its end cuts the whole connection (accepted).
      if (over.aborted) free();
      else {
        const cut = setTimeout(() => request.raw.socket.destroy(),
          ANSWER_BASE_MS + (row?.bytes.length ?? 0) / LEAST_BYTES_PER_MS);
        over.addEventListener("abort", () => { clearTimeout(cut); free(); }, { once: true });
      }
    }
    if (!row) throw new HttpError(404, "not_found");
    await rate.check(row.quota === "stranger" ? "filesStranger" : "filesFriend", account);
    return reply.headers(HEADERS).type(types.get(row.kind)!).send(row.bytes);
  });
}
