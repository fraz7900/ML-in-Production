import websocket from "@fastify/websocket";
import {
  newOpaqueId, ringIsLive, ServerEvent, SessionToken, SIGNALING_PROTOCOL_VERSION, StandardPushPayload, VoipPushPayload,
  type RingingCall,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import { Revocations } from "./auth/revocations.js";
import { authenticate, type Session } from "./auth/routes.js";
import { one, transact, type Db } from "./db.js";
import { HttpError } from "./http.js";
import type { RateLimiter } from "./limits.js";

type WithoutEnvelope<T> = T extends ServerEvent ? Omit<T, "v" | "eventId"> : never;
export type EventBody = WithoutEnvelope<ServerEvent>;
type CanSend = () => Promise<boolean>;
export interface Push {
  standard(account: string, payload: StandardPushPayload, signal: AbortSignal, canSend: CanSend): void | Promise<void>;
  voip(account: string, payload: VoipPushPayload, signal: AbortSignal): void | Promise<void>;
}
type DeliveryAction = () => void | Promise<void>;
type Job = { account: string; run: DeliveryAction };
export type Deliver = {
  (accounts: string[], operation: (account: string) => void | Promise<void>): void;
  required(operation: DeliveryAction): void;
};

export type AuthorizeDelivery = (db: PoolClient) => Promise<boolean>;
type Send = (data: string, authorize?: AuthorizeDelivery, ring?: RingingCall) => Promise<void>;

export const EVENT_PROTOCOL = "yaarian.v1";
const WORKERS = 4;
const MAX_PENDING_DELIVERIES = 256;
const PUSH_TIMEOUT_MS = 1_500;

class DeliveryQueue {
  private readonly pending: Job[] = [];
  private readonly active = new Set<string>();
  private scheduled = false;

  constructor(private readonly warnDropped: () => void) {}

  enqueue(job: Job): void {
    if (this.pending.length + this.active.size >= MAX_PENDING_DELIVERIES) {
      this.warnDropped();
      return;
    }
    this.pending.push(job);
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      this.drain();
    });
  }

  private drain(): void {
    while (this.active.size < WORKERS) {
      const index = this.pending.findIndex(({ account }) => !this.active.has(account));
      if (index < 0) return;
      const { account, run } = this.pending.splice(index, 1)[0]!;
      this.active.add(account);
      void Promise.resolve().then(run).catch(this.warnDropped).finally(() => {
        this.active.delete(account);
        this.drain();
      });
    }
  }
}

export class Delivery {
  private readonly listeners = new Map<string, Set<Send>>();
  private readonly pushes: DeliveryQueue;
  private readonly activePushes = new Set<string>();
  private readonly inFlight = { standard: 0, voip: 0 };

  constructor(private readonly push: Push | undefined, readonly warnDropped: () => void = () => undefined) {
    this.pushes = new DeliveryQueue(warnDropped);
  }

  subscribe(account: string, send: Send): () => void {
    const listeners = this.listeners.get(account) ?? new Set();
    listeners.add(send);
    this.listeners.set(account, listeners);
    return () => {
      listeners.delete(send);
      if (!listeners.size) this.listeners.delete(account);
    };
  }

  async event(accounts: string[], body: EventBody, authorize?: AuthorizeDelivery): Promise<void> {
    const frame = JSON.stringify(ServerEvent.parse({
      ...body, v: SIGNALING_PROTOCOL_VERSION, eventId: newOpaqueId("evt"),
    }));
    const ring = body.type === "call.ringing" ? body.call : undefined;
    await Promise.all(accounts.flatMap((account) =>
      [...(this.listeners.get(account) ?? [])].map((send) => send(frame, authorize, ring))));
  }

  standard(account: string, payload: StandardPushPayload, eligible: CanSend = async () => true): void {
    this.enqueuePush(account, "standard", async (push, signal) => {
      const canSend = async () => !signal.aborted && await eligible().catch(() => {
        this.warnDropped();
        return false;
      }) && !signal.aborted;
      if (await canSend()) await push.standard(account, StandardPushPayload.parse(payload), signal, canSend);
    });
  }

  voip(account: string, eligiblePayload: () => Promise<VoipPushPayload | undefined>): void {
    this.enqueuePush(account, "voip", async (push, signal) => {
      const payload = await eligiblePayload();
      if (payload && !signal.aborted) await push.voip(account, VoipPushPayload.parse(payload), signal);
    });
  }

  private enqueuePush(account: string, kind: keyof Push,
    send: (push: Push, signal: AbortSignal) => Promise<void>): void {
    const push = this.push;
    if (!push) return;
    this.pushes.enqueue({ account, run: async () => {
      if (this.activePushes.has(account) || this.inFlight[kind] >= WORKERS) {
        this.warnDropped();
        return;
      }
      this.activePushes.add(account);
      this.inFlight[kind]++;
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          this.warnDropped();
          resolve();
        }, PUSH_TIMEOUT_MS);
        timer.unref();
      });
      const pending = send(push, controller.signal).catch(() => {
        if (!controller.signal.aborted) this.warnDropped();
      }).finally(() => {
        this.activePushes.delete(account);
        this.inFlight[kind]--;
      });
      try {
        await Promise.race([pending, timeout]);
      } finally {
        clearTimeout(timer);
      }
    } });
  }
}

const deliveryQueues = new WeakMap<Pool, DeliveryQueue>();

export async function friendshipPushEligible(pool: Pool, friendship: string, sender: string, recipient: string,
  requireMutual: boolean): Promise<boolean> {
  return Boolean(await one(pool, `
    SELECT clock_timestamp()
    FROM friendships f
    JOIN accounts a ON a.id = $2 AND a.status = 'active'
    JOIN accounts b ON b.id = $3 AND b.status = 'active'
    WHERE f.id = $1 AND f.removed_at IS NULL
      AND ((f.account_a = $2 AND f.account_b = $3) OR (f.account_a = $3 AND f.account_b = $2))
      AND NOT EXISTS (SELECT 1 FROM blocks
        WHERE (blocker = $2 AND target = $3) OR (blocker = $3 AND target = $2))
      AND (NOT $4::boolean OR (f.warmed_up_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = $2)
        AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = $3)))
  `, [friendship, sender, recipient, requireMutual]));
}

export async function change<T>(
  pool: Pool,
  operation: (db: PoolClient, deliver: Deliver) => Promise<T>,
): Promise<T> {
  const actions: Job[] = [];
  const required: DeliveryAction[] = [];
  const deliver: Deliver = Object.assign(
    (accounts: string[], action: (account: string) => void | Promise<void>) => {
      for (const account of accounts) actions.push({ account, run: () => action(account) });
    },
    { required: (action: DeliveryAction) => { required.push(action); } },
  );
  async function dispatch() {
    for (const job of actions) deliveryQueues.get(pool)?.enqueue(job);
    for (const action of required) await action();
  }

  let result: T;
  try {
    result = await transact(pool, (db) => operation(db, deliver));
  } catch (error) {
    if (error instanceof HttpError && error.commit) await dispatch();
    throw error;
  }
  await dispatch();
  return result;
}

export function registerEvents(app: FastifyInstance, pool: Pool, delivery: Delivery, rate: RateLimiter): void {
  if (!deliveryQueues.has(pool)) deliveryQueues.set(pool, new DeliveryQueue(delivery.warnDropped));
  const revocations = new Revocations(pool);
  app.addHook("preClose", async () => revocations.close());
  const sessions = new WeakMap<FastifyRequest, { session: Session; token: string }>();
  void app.register(websocket, {
    options: { maxPayload: 1024, handleProtocols: (protocols: Set<string>) => protocols.has(EVENT_PROTOCOL) ? EVENT_PROTOCOL : false },
    errorHandler: (_error, socket) => socket.terminate(),
  });
  // Register after the plugin so it can intercept the upgrade.
  void app.register(async (routes) => {
    routes.get("/v1/events", {
      websocket: true,
      preValidation: async (request) => {
        const protocols = request.headers["sec-websocket-protocol"]?.split(",").map((value) => value.trim());
        const credential = SessionToken.safeParse(protocols?.find((value) => value !== EVENT_PROTOCOL));
        if (protocols?.length !== 2 || !protocols.includes(EVENT_PROTOCOL) || !credential.success ||
          Object.keys(request.query as object).length) throw new HttpError(401, "unauthorized");
        const token = credential.data;
        const session = await authenticate(pool, token);
        await rate.check("events", session.accountId);
        await revocations.listen();
        sessions.set(request, { session, token });
      },
    }, (socket, request) => {
      const { session, token } = sessions.get(request)!;
      let sequence = Promise.resolve();
      let expiryTimer: NodeJS.Timeout | undefined;
      const close = () => {
        unsubscribe();
        socket.close(1008);
      };
      const current = async (db: Db) => {
        const checked = await authenticate(db, token);
        if (checked.accountId !== session.accountId) throw new HttpError(401, "unauthorized");
        return checked;
      };
      const scheduleExpiry = ({ checkedAt, expiresAt }: Session) => {
        clearTimeout(expiryTimer);
        if (socket.readyState !== socket.OPEN) return;
        const delay = Math.min(2_147_483_647, Math.max(1, expiresAt.getTime() - checkedAt.getTime()));
        expiryTimer = setTimeout(() => { void current(pool).then(scheduleExpiry).catch(close); }, delay);
        expiryTimer.unref();
      };
      const send: Send = (data, authorize, ring) => {
        sequence = sequence.then(() => transact(pool, async (client) => {
          if (socket.readyState !== socket.OPEN) return;
          await client.query("SET LOCAL lock_timeout = '3s'");
          if (!await one(client, "SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE", [session.tokenHash])) {
            throw new HttpError(401, "unauthorized");
          }
          if (authorize) {
            try {
              if (!await authorize(client)) return;
            } catch (error) {
              if (error instanceof HttpError && error.status < 500) return;
              throw error;
            }
          }
          // Lock waits and the relationship checks above may have crossed a deadline.
          const checked = await current(client);
          if (ring && !ringIsLive(ring, checked.checkedAt)) return;
          if (socket.readyState !== socket.OPEN) return;
          if (socket.bufferedAmount < 256_000) socket.send(data);
          else delivery.warnDropped();
        })).catch((error: unknown) => {
          if (!(error instanceof HttpError && error.status < 500)) delivery.warnDropped();
          close();
        });
        return sequence;
      };
      const unsubscribeEvents = delivery.subscribe(session.accountId, send);
      const unsubscribeRevoke = revocations.subscribe(session, close);
      const unsubscribe = () => {
        unsubscribeEvents();
        unsubscribeRevoke();
        clearTimeout(expiryTimer);
      };
      // A revocation may have committed between the HTTP check and subscription.
      sequence = current(pool).then(scheduleExpiry).catch(close);
      socket.on("message", close);
      socket.on("error", () => socket.terminate());
      socket.once("close", unsubscribe);
    });
  });
}
