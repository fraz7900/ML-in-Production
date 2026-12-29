import { AsyncLocalStorage } from "node:async_hooks";

import type { FastifyInstance, FastifyReply } from "fastify";

import { budgetExpired, deadlineAfter, remainingMs, type Deadline } from "./auth/deadline.js";
import type { Session } from "./auth/session-lookup.js";
import { SignInLine } from "./auth/sign-in-line.js";
import { POOL_CHECKOUT_TIMEOUT_MS, type AppPools, type Db } from "./db.js";

type Release = () => void;
type Bucket = { active: number; waiting: Set<() => boolean> };

export class Admission {
  private readonly accounts = new Map<string, Bucket>();

  constructor(private readonly slots: number) {}

  async run<T>(account: string, signal: AbortSignal, deadline: Deadline, task: () => Promise<T>): Promise<T> {
    const release = await this.acquire(account, signal, deadline);
    try {
      return await task();
    } finally {
      release();
    }
  }

  async acquire(account: string, signal: AbortSignal, deadline: Deadline): Promise<Release> {
    const expired = () => signal.aborted || remainingMs(deadline) <= 0;
    if (expired()) throw budgetExpired();

    const bucket = this.accounts.get(account) ?? { active: 0, waiting: new Set<() => boolean>() };
    this.accounts.set(account, bucket);
    const release = () => {
      // Hand the slot directly to the oldest live waiter so another arrival cannot take it in between.
      for (const grant of bucket.waiting) if (grant()) return;
      if (--bucket.active === 0) this.accounts.delete(account);
    };
    if (bucket.active < this.slots) {
      ++bucket.active;
      return release;
    }

    return new Promise((resolve, reject) => {
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener("abort", fail);
        bucket.waiting.delete(grant);
      }
      function fail() {
        finish();
        reject(budgetExpired());
      }
      function grant() {
        if (expired()) { fail(); return false; }
        finish();
        resolve(release);
        return true;
      }
      const timer = setTimeout(fail, remainingMs(deadline));
      bucket.waiting.add(grant);
      signal.addEventListener("abort", fail, { once: true });
    });
  }
}

interface RequestScope {
  pools: AppPools;
  admission: Admission;
  line: SignInLine;
  signal: AbortSignal;
  slot?: Promise<Release>;
  finished?: boolean;
}

const requests = new AsyncLocalStorage<RequestScope>();

// Aborted when the client of the request being handled has gone.
export const requestSignal = (): AbortSignal => requests.getStore()?.signal ?? new AbortController().signal;

// The sign-in line of the app whose request is being handled.
export const requestLine = (): SignInLine | undefined => requests.getStore()?.line;

// Wrapped around the foreground route handler and around the WebSocket upgrade's preValidation.
// A disconnected request stops waiting for admission. An admitted handler owns its slot until its work settles.
export function registerAdmission(app: FastifyInstance, pools: AppPools, slots: number) {
  const admission = new Admission(slots);
  // One connection of the sign-in pool is left for the revocation listener.
  const line = new SignInLine(Math.max(1, (pools.preAuth.options.max ?? 1) - 1));
  const around = async <T>(reply: FastifyReply, run: () => T | Promise<T>): Promise<T> => {
    const abort = new AbortController();
    const close = () => abort.abort();
    reply.raw.once("close", close);
    if (reply.raw.destroyed) close();
    const scope: RequestScope = { pools, admission, line, signal: abort.signal };
    try {
      return await requests.run(scope, run);
    } finally {
      scope.finished = true;
      reply.raw.off("close", close);
      close();
      const release = await scope.slot?.catch(() => undefined);
      release?.();
    }
  };

  app.addHook("onRoute", (route) => {
    // The WebSocket plugin receives the socket handler here. Its HTTP upgrade uses preValidation instead.
    if (route.websocket || route.wsHandler) return;
    const handler = route.handler;
    route.handler = function (request, reply) {
      return around(reply, () => handler.call(this, request, reply));
    };
  });
  return around;
}

export type AdmissionScope = ReturnType<typeof registerAdmission>;

export async function admitAuthenticated<T extends Pick<Session, "accountId" | "status">>(db: Db,
  deadline: Deadline | undefined, keyHash: string, lookup: (db: Db, signal?: AbortSignal) => Promise<T>): Promise<T> {
  const scope = requests.getStore();
  if (!scope || scope.finished || (db !== scope.pools.foreground && db !== scope.pools.preAuth)) return lookup(db);
  if (scope.signal.aborted) throw budgetExpired();
  const session = await scope.line.run(keyHash, scope.signal, deadline,
    () => lookup(scope.pools.preAuth, scope.signal));
  scope.slot ??= scope.admission.acquire(session.accountId, scope.signal,
    deadline ?? deadlineAfter(POOL_CHECKOUT_TIMEOUT_MS));
  await scope.slot;
  if (scope.signal.aborted || (deadline && remainingMs(deadline) <= 0)) throw budgetExpired();
  return session;
}
