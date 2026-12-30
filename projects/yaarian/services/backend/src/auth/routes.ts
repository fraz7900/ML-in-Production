import {
  CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, INVITATION_HEADER, RegisterRequest,
  RenewSessionResponse, SessionToken,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { admitAuthenticated, requestSignal } from "../admission.js";
import { containsObviousNameOrPlace } from "../catalog.js";
import { one, transact, type Db } from "../db.js";
import { HttpError, parse } from "../http.js";
import type { Services } from "../services.js";
import { isBarred, markSignedIn } from "./barred.js";
import { requestDeadline, type Deadline } from "./deadline.js";
import { SESSION_TTL_SECONDS, digest, registrar } from "./replace.js";
import { lookupSession, type Session } from "./session-lookup.js";

export type { Session };

interface SignIn { whileSuspended?: boolean }

/** The session behind a key. 401: no such sign-in, or a closed account. 403 `suspended`: suspended or banned. */
export async function authenticate(db: Db, token: unknown, deadline?: Deadline, { whileSuspended }: SignIn = {}): Promise<Session> {
  const parsed = SessionToken.safeParse(token);
  if (!parsed.success) throw new HttpError(401, "unauthorized");
  const keyHash = digest(parsed.data);
  return admitAuthenticated(db, deadline, keyHash, async (lookupDb, signal) => {
    const session = await lookupSession(lookupDb, keyHash, deadline, signal);
    if (!session || session.expiresAt <= session.checkedAt || session.status === "closed") throw new HttpError(401, "unauthorized");
    if (isBarred(session) && !whileSuspended) throw new HttpError(403, "suspended");
    return session;
  });
}

export function requestSession(pool: Pool, request: FastifyRequest, options?: SignIn): Promise<Session> {
  const token = /^Bearer ([^ ]+)$/i.exec(request.headers.authorization ?? "")?.[1];
  return authenticate(pool, token, requestDeadline(request), options).then((session) => markSignedIn(request, session));
}

export function viewer(pool: Pool, request: FastifyRequest): Promise<string> {
  return requestSession(pool, request).then((session) => session.accountId);
}

export function registerAuth(app: FastifyInstance, services: Services): void {
  const { pool, rate } = services;
  const register = registrar(services);
  app.post("/v1/accounts", async (request, reply) => {
    const body = parse(RegisterRequest, request.body);
    // Its form is checked before the database is read; the value is never logged.
    const closeAccount = parse(ExistingAccountValue.optional(), request.headers[CLOSE_ACCOUNT_HEADER.toLowerCase()]);
    if (containsObviousNameOrPlace(body.handle)) throw new HttpError(400, "invalid_request");
    await rate.check("registerGlobal", "all");
    const installId = body.installId.toLowerCase();
    await rate.check("register", installId);
    // Only the hash goes to the database, so no statement, error or log of it can show the id.
    const outcome = await register({ installHash: digest(installId), handle: body.handle,
      clientVersion: body.clientVersion, termsVersion: body.acceptedTermsVersion, closeAccount,
      invitation: request.headers[INVITATION_HEADER.toLowerCase()] }, requestSignal());
    reply.header("cache-control", "no-store");
    if (outcome.kind === "confirm") {
      // The one reply that carries the value. Nothing was written.
      reply.header(EXISTING_ACCOUNT_HEADER, outcome.value);
      throw new HttpError(409, "conflict");
    }
    return reply.code(201).send(outcome.response);
  });

  app.post("/v1/session/renew", async (request, reply) => {
    if (request.body !== undefined) throw new HttpError(400, "invalid_request");
    // Open to a suspended person, as sign-out and the own status are: none of them may cost them the sign-in (T-053).
    const session = await requestSession(pool, request, { whileSuspended: true });
    await rate.check("sessionRenew", session.accountId);
    const updated = await transact(pool, async (db) => {
      // Lock the session row before reading clock_timestamp() in the UPDATE: PostgreSQL evaluates the WHERE clause
      // before waiting on a FOR SHARE lock held by delivery.ts and does not re-evaluate it when the lock holder
      // leaves the row unchanged (F-T-033-21).
      const locked = await one(db, "SELECT 1 FROM sessions WHERE token_hash = $1 FOR NO KEY UPDATE", [session.tokenHash]);
      if (!locked) throw new HttpError(401, "unauthorized");
      const row = await one<{ expiresAt: Date }>(db, `
        UPDATE sessions
        SET expires_at = clock_timestamp() + make_interval(secs => $2)
        WHERE token_hash = $1 AND expires_at > clock_timestamp()
        RETURNING expires_at AS "expiresAt"
      `, [session.tokenHash, SESSION_TTL_SECONDS]);
      if (!row) throw new HttpError(401, "unauthorized");
      return row;
    });
    return reply.header("cache-control", "no-store").code(200)
      .send(RenewSessionResponse.parse({ expiresAt: updated.expiresAt.toISOString() }));
  });

  app.delete("/v1/session", async (request, reply) => {
    if (request.body !== undefined) throw new HttpError(400, "invalid_request");
    const session = await requestSession(pool, request, { whileSuspended: true });
    await pool.query("DELETE FROM sessions WHERE token_hash = $1", [session.tokenHash]);
    return reply.header("cache-control", "no-store").code(204).send();
  });
}
