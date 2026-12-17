import websocket from "@fastify/websocket";
import {
  newOpaqueId, ringIsLive, ServerEvent, SessionToken, SIGNALING_PROTOCOL_VERSION, StandardPushPayload, VoipPushPayload,
  type RingingCall,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import { Revocations } from "./auth/revocations.js";
import { authenticate, type Session } from "./auth/routes.js";
import { transact, type Db } from "./db.js";
import { HttpError } from "./http.js";
import type { RateLimiter } from "./limits.js";

type WithoutEnvelope<T> = T extends ServerEvent ? Omit<T, "v" | "eventId"> : never;
export type EventBody = WithoutEnvelope<ServerEvent>;
export interface Push {
  standard(account: string, payload: StandardPushPayload): void | Promise<void>;
  voip(account: string, payload: VoipPushPayload): void | Promise<void>;
}
export type Deliver = (operation: () => void | Promise<void>) => void;

type Send = (data: string, db?: PoolClient, ring?: RingingCall) => Promise<void>;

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

  async event(accounts: string[], body: EventBody, db?: PoolClient): Promise<void> {
    const frame = JSON.stringify(ServerEvent.parse({
      ...body, v: SIGNALING_PROTOCOL_VERSION, eventId: newOpaqueId("evt"),
    }));
    const ring = body.type === "call.ringing" ? body.call : undefined;
    await Promise.all(accounts.flatMap((account) =>
      [...(this.listeners.get(account) ?? [])].map((send) => send(frame, db, ring))));
  }

  async standard(account: string, payload: StandardPushPayload): Promise<void> {
    await this.push?.standard(account, StandardPushPayload.parse(payload));
  }

  async voip(account: string, payload: VoipPushPayload): Promise<void> {
    await this.push?.voip(account, VoipPushPayload.parse(payload));
  }
}

export async function change<T>(
  pool: Pool,
  operation: (db: PoolClient, deliver: Deliver) => Promise<T>,
): Promise<T> {
  const actions: Array<() => void | Promise<void>> = [];
  async function dispatch() {
    for (const action of actions) {
      try {
        await action();
      } catch {
        // Best-effort deliveries cannot change the outcome of a committed request.
      }
    }
  }

  let result: T;
  try {
    result = await transact(pool, (db) => operation(db, (action) => actions.push(action)));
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
      const close = () => {
        unsubscribe();
        socket.close(1008);
      };
      const current = async (db: Db, lockSession = false) => {
        const checked = await authenticate(db, token, lockSession);
        if (checked.accountId !== session.accountId) throw new HttpError(401, "unauthorized");
        return checked;
      };
      const send: Send = (data, db, ring) => {
        const authorizedSend = async (client: PoolClient) => {
          if (socket.readyState !== socket.OPEN) return;
          const checked = await current(client, true);
          if (ring && !ringIsLive(ring, checked.checkedAt)) return;
          if (socket.readyState === socket.OPEN && socket.bufferedAmount < 256_000) socket.send(data);
        };
        sequence = sequence.then(() => db ? authorizedSend(db) : transact(pool, authorizedSend)).catch(close);
        return sequence;
      };
      const unsubscribeEvents = delivery.subscribe(session.accountId, send);
      const unsubscribeRevoke = revocations.subscribe(session, close);
      const unsubscribe = () => {
        unsubscribeEvents();
        unsubscribeRevoke();
      };
      // A revocation may have committed between the HTTP check and subscription.
      sequence = current(pool).then(() => undefined).catch(close);
      socket.on("message", close);
      socket.on("error", () => socket.terminate());
      socket.once("close", unsubscribe);
    });
  });
}
