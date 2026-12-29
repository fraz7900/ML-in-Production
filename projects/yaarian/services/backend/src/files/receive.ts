// T-056: taking a file in. A feature brings the kind and its route; everything before the store is done here. No route
// of the server uses it: the server's list of kinds is empty.
import type { IncomingMessage } from "node:http";
import type { Readable } from "node:stream";
import { finished } from "node:stream";

import { MAX_FILE_BYTES, UPLOAD_KEY_HEADER, UploadKey } from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";

import type { AdmissionScope } from "../admission.js";
import { requestSession, type Session } from "../auth/routes.js";
import { one } from "../db.js";
import { HttpError } from "../http.js";
import type { RateLimiter } from "../limits.js";
import type { Kind } from "./kinds.js";
import { createFileStore, OTHERS_END_PERCENT } from "./store.js";

export const UPLOAD_TIMES = Object.freeze({
  stageMs: 5_000, // for everything before the body
  sumMs: 10_000, // how old the sum of the store may be
  graceMs: 3_000, // before the speed counts
  tickMs: 1_000,
  bytesPerSecond: 20_000, // the least a body may come with
  cutMs: 1_000, // from the answer of a refusal to the cut
});
export type UploadTimes = Record<keyof typeof UPLOAD_TIMES, number>;

const MB = 1_048_576;
const MEDIA_TYPE = /^[a-z]+\/[a-z0-9.+-]+$/;

export interface Lease { readonly held: boolean; release(): void }

/** One place for a person and `max` for the server. A lease is freed once, whoever asks and however often. */
export function createPlaces(max = 4) {
  const holders = new Set<string>();
  return {
    get taken() { return holders.size; },
    take(owner: string): Lease | undefined {
      if (holders.has(owner) || holders.size >= max) return undefined;
      holders.add(owner);
      let held = true;
      return {
        get held() { return held; },
        release() {
          if (!held) return;
          held = false;
          holders.delete(owner);
        },
      };
    },
  };
}

export interface Upload {
  kind: string;
  method: "PUT" | "POST";
  url: string;
  /** What the save is for, from the parameters and headers of the request. */
  target(request: FastifyRequest): string;
  answer(reply: FastifyReply, fileId: string): unknown;
}

export type Receiver = ((upload: Upload) => void) & { readonly places: ReturnType<typeof createPlaces> };

interface Options {
  kinds: readonly Kind[];
  /** The pool for files: the questions of the stage and the store. */
  pool: Pool;
  preAuth: Pool;
  rate: RateLimiter;
  admit: AdmissionScope;
  maxTotalMb: number | undefined;
  warn: (code: "files_full" | "files_nearly_full") => void;
  times?: Partial<UploadTimes> | undefined;
}

interface Taken { lease: Lease; session: Session; working: boolean }

async function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(503, "internal")), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

// What the head alone shows. The declared length holds: Node gives no more, and a body that ends early is an error.
function checkHead(request: FastifyRequest, kind: Kind, types: readonly string[]) {
  const said = request.raw.headersDistinct["content-type"];
  if (said?.length !== 1 || !types.includes(said[0]!)) throw new HttpError(415, "bad_request");
  const length = request.headers["content-length"];
  if (length === undefined || request.headers["transfer-encoding"] !== undefined) {
    throw new HttpError(411, "bad_request");
  }
  const size = Number(length);
  if (size > Math.min(kind.maxBytes, MAX_FILE_BYTES)) throw new HttpError(413, "bad_request");
  const key = UploadKey.safeParse(request.headers[UPLOAD_KEY_HEADER]);
  if (size === 0 || !key.success) throw new HttpError(400, "invalid_request");
  return { size, key: key.data };
}

// The body into memory, at the least speed or faster. What came with the head is read, and so counted, like the rest.
function readBody(payload: Readable, times: UploadTimes): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let got = 0, ticks = 0;
    const collect = (chunk: Buffer) => {
      chunks.push(chunk);
      got += chunk.length;
    };
    const end = () => {
      clearInterval(timer);
      payload.off("data", collect);
      stopWaiting();
    };
    const timer = setInterval(() => {
      const counted = ++ticks * times.tickMs - times.graceMs;
      if (counted < 0 || got > times.bytesPerSecond * counted / 1_000) return;
      end();
      chunks.length = 0; // the stream flows on, and what still comes is kept by nobody
      reject(new HttpError(408, "bad_request"));
    }, times.tickMs);
    payload.on("data", collect);
    // Also for a phone that had left before the reading began.
    const stopWaiting = finished(payload, (error) => {
      end();
      if (error) reject(new HttpError(400, "bad_request"));
      else resolve(Buffer.concat(chunks));
    });
  });
}

// The answer says that this connection ends; a phone that goes on sending is cut a moment later.
function closeAfter(request: FastifyRequest, reply: FastifyReply, ms: number) {
  const { socket } = request.raw;
  reply.header("connection", "close");
  reply.raw.once("finish", () => {
    const cut = setTimeout(() => socket.destroy(), ms);
    socket.once("close", () => clearTimeout(cut));
  });
}

export function createReceiver(app: FastifyInstance, options: Options): Receiver {
  const { kinds, pool, preAuth, rate, admit, warn } = options;
  const times: UploadTimes = { ...UPLOAD_TIMES, ...options.times };
  // A total that is not known stops the start here: it is never taken for room.
  const maxTotalMb = options.maxTotalMb ?? 0;
  const store = createFileStore({ pool, kinds, maxTotalMb, warn });
  const places = createPlaces();
  const uploads = new WeakMap<FastifyRequest, Taken>();

  // A hint for the stage; the store counts exactly. Asked once for all who wait, and kept a short while.
  let sum: { at: number; value: Promise<number> } | undefined;
  const stored = () => {
    if (!sum || performance.now() - sum.at >= times.sumMs) {
      const value = one<{ stored: number }>(pool, "SELECT coalesce(sum(size), 0)::float8 AS stored FROM files")
        .then((row) => row!.stored);
      sum = { at: performance.now(), value };
      value.catch(() => {
        if (sum?.value === value) sum = undefined;
      });
    }
    return sum.value;
  };

  // The rest of the stage, in this order. The sign-in here is not the decision: the store reads everything anew.
  async function ask(request: FastifyRequest, reply: FastifyReply, kind: Kind, { size, key }: { size: number; key: string }) {
    const session = await admit(reply, () => requestSession(preAuth, request));
    const owner = session.accountId;
    const account = await one<{ profile_set: boolean }>(pool, "SELECT profile_set FROM accounts WHERE id = $1", [owner]);
    if (!account?.profile_set) throw new HttpError(409, "conflict");
    await rate.check("uploads", owner);
    const known = await one(pool, "SELECT 1 FROM files WHERE owner_id = $1 AND kind = $2 AND upload_key = $3",
      [owner, kind.name, key]);
    const end = maxTotalMb * MB * (kind.lastTenth ? 100 : OTHERS_END_PERCENT);
    if (!known && (await stored() + size) * 100 > end) {
      warn("files_full");
      throw new HttpError(503, "files_full");
    }
    return session;
  }

  async function stage(request: FastifyRequest, reply: FastifyReply, kind: Kind, types: readonly string[]) {
    const head = checkHead(request, kind, types);
    const session = await inTime(ask(request, reply, kind, head), times.stageMs);
    // Still there, and a place: nothing is waited for between the two.
    const { socket } = request.raw;
    const lease = socket.destroyed ? undefined : places.take(session.accountId);
    if (!lease) throw new HttpError(503, "internal");
    const taken: Taken = { lease, session, working: false };
    uploads.set(request, taken);
    // Until the work begins, the place lasts as long as the connection. From then on only the end of the work frees it.
    const gone = () => {
      socket.off("close", gone);
      if (!taken.working) lease.release();
    };
    socket.once("close", gone);
    reply.raw.once("close", gone);
  }

  const receive = (upload: Upload) => {
    const kind = kinds.find(({ name }) => name === upload.kind);
    const types = Array.from(kind?.types ?? []);
    if (!kind || types.length === 0 || !types.every((type) => MEDIA_TYPE.test(type))) {
      throw new Error("a kind of file is wrong");
    }
    void app.register(async (scope) => {
      // This scope reads the kind's types and no other; the rest of the app does not read them.
      scope.removeAllContentTypeParsers();
      for (const type of types) scope.addContentTypeParser(type,
        (_request: FastifyRequest, payload: IncomingMessage) => readBody(payload, times));
      scope.route({
        method: upload.method,
        url: upload.url,
        onRequest: (request, reply) => stage(request, reply, kind, types),
        // A refusal closes when it comes from the stage, or while the body still comes.
        onSend: async (request, reply, payload) => {
          if (reply.statusCode >= 400 && (!uploads.has(request) || !request.raw.complete)) {
            closeAfter(request, reply, times.cutMs);
          }
          return payload;
        },
        handler: async (request, reply) => {
          const taken = uploads.get(request)!;
          // A phone that left before this has given its place back already.
          if (!taken.lease.held) throw new HttpError(503, "internal");
          taken.working = true;
          let id: string;
          try {
            const held = store.take(kind.name, { target: upload.target(request),
              key: request.headers[UPLOAD_KEY_HEADER] as string, bytes: request.body as Buffer });
            id = await store.keep(held, taken.session);
          } finally {
            taken.lease.release();
          }
          return upload.answer(reply, id);
        },
      });
    });
  };
  return Object.assign(receive, { places });
}
