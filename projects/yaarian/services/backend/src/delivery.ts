import websocket from "@fastify/websocket";
import {
  newOpaqueId, ServerEvent, SIGNALING_PROTOCOL_VERSION, StandardPushPayload, VoipPushPayload,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import { authenticate, type Session } from "./auth/routes.js";
import { transact } from "./db.js";
import { HttpError } from "./http.js";
import type { RateLimiter } from "./limits.js";

type WithoutEnvelope<T> = T extends ServerEvent ? Omit<T, "v" | "eventId"> : never;
export type EventBody = WithoutEnvelope<ServerEvent>;
export interface Push {
  standard(account: string, payload: StandardPushPayload): void | Promise<void>;
  voip(account: string, payload: VoipPushPayload): void | Promise<void>;
}
export type Deliver = (operation: () => void | Promise<void>) => void;

export class Delivery {
  private readonly listeners = new Map<string, Set<(data: string) => void>>();

  constructor(private readonly push: Push | undefined) {}

  subscribe(account: string, send: (data: string) => void): () => void {
    const listeners = this.listeners.get(account) ?? new Set();
    listeners.add(send);
    this.listeners.set(account, listeners);
    return () => {
      listeners.delete(send);
      if (!listeners.size) this.listeners.delete(account);
    };
  }

  event(accounts: string[], body: EventBody): void {
    const frame = JSON.stringify(ServerEvent.parse({
      ...body, v: SIGNALING_PROTOCOL_VERSION, eventId: newOpaqueId("evt"),
    }));
    for (const account of accounts) {
      for (const send of this.listeners.get(account) ?? []) send(frame);
    }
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

const PROTOCOL = "yaarian.v1";

export function registerEvents(app: FastifyInstance, pool: Pool, delivery: Delivery, rate: RateLimiter): void {
  const sessions = new WeakMap<FastifyRequest, { session: Session; token: string }>();
  void app.register(websocket, {
    options: { maxPayload: 1024, handleProtocols: (protocols: Set<string>) => protocols.has(PROTOCOL) ? PROTOCOL : false },
    errorHandler: (_error, socket) => socket.terminate(),
  });
  // Register after the plugin so it can intercept the upgrade.
  void app.register(async (routes) => {
    routes.get("/v1/events", {
      websocket: true,
      preValidation: async (request) => {
        const protocols = request.headers["sec-websocket-protocol"]?.split(",").map((value) => value.trim());
        const token = protocols?.find((value) => value !== PROTOCOL);
        if (protocols?.length !== 2 || !protocols.includes(PROTOCOL) || !token ||
          Object.keys(request.query as object).length) throw new HttpError(401, "unauthorized");
        const session = await authenticate(pool, token);
        await rate.check("events", session.accountId);
        sessions.set(request, { session, token });
      },
    }, (socket, request) => {
      const { session, token } = sessions.get(request)!;
      const send = (data: string) => {
        if (Date.now() >= session.expiresAt.getTime()) socket.close(1008);
        else if (socket.readyState === socket.OPEN && socket.bufferedAmount < 256_000) socket.send(data);
      };
      const unsubscribe = delivery.subscribe(session.accountId, send);
      const refresh = setInterval(() => {
        void authenticate(pool, token).catch(() => socket.close(1008));
      }, 1000);
      refresh.unref();
      socket.on("message", () => socket.close(1008));
      socket.on("error", () => socket.terminate());
      socket.once("close", () => {
        clearInterval(refresh);
        unsubscribe();
      });
    });
  });
}
