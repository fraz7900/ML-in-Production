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
export interface Push {
  standard(account: string, payload: StandardPushPayload): void | Promise<void>;
  voip(account: string, payload: VoipPushPayload): void | Promise<void>;
}
type DeliveryAction = () => void | Promise<void>;
export type Deliver = {
  (operation: DeliveryAction): void;
  required(operation: DeliveryAction): void;
};

export type AuthorizeDelivery = (db: PoolClient) => Promise<boolean>;
type Send = (data: string, authorize?: AuthorizeDelivery, ring?: RingingCall) => Promise<void>;

export const EVENT_PROTOCOL = "yaarian.v1";

export class Delivery {
  private readonly listeners = new Map<string, Set<Send>>();

  constructor(private readonly push: Push | undefined) {}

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

  async standard(account: string, payload: StandardPushPayload): Promise<void> {
    await this.push?.standard(account, StandardPushPayload.parse(payload));
  }

  async voip(account: string, payload: VoipPushPayload): Promise<void> {
    await this.push?.voip(account, VoipPushPayload.parse(payload));
  }
}

const deliveryQueues = new WeakMap<Pool, DeliveryAction[]>();
const MAX_PENDING_DELIVERIES = 256;

function enqueueDeliveries(pool: Pool, actions: DeliveryAction[]): void {
  if (!actions.length) return;
  const current = deliveryQueues.get(pool);
  if (current) {
    current.push(...actions.slice(0, MAX_PENDING_DELIVERIES - current.length));
    return;
  }
  const queue = actions.slice(0, MAX_PENDING_DELIVERIES);
  deliveryQueues.set(pool, queue);
  setImmediate(async () => {
    while (queue.length) {
      try {
        await queue[0]!();
      } catch {
        // A failed delivery does not prevent later deliveries.
      }
      queue.shift();
    }
    deliveryQueues.delete(pool);
  });
}

export async function change<T>(
  pool: Pool,
  operation: (db: PoolClient, deliver: Deliver) => Promise<T>,
): Promise<T> {
  const actions: DeliveryAction[] = [];
  const required: DeliveryAction[] = [];
  const deliver: Deliver = Object.assign(
    (action: DeliveryAction) => { actions.push(action); },
    { required: (action: DeliveryAction) => { required.push(action); } },
  );
  async function dispatch() {
    enqueueDeliveries(pool, actions);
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
          if (socket.readyState === socket.OPEN && socket.bufferedAmount < 256_000) socket.send(data);
        })).catch(close);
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
