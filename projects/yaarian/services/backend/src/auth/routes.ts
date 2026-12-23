import { createHash, randomBytes } from "node:crypto";

import {
  RegisterRequest, RegisterResponse, RenewSessionResponse, SessionToken, newOpaqueId,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { admitAuthenticated } from "../admission.js";
import { containsObviousNameOrPlace } from "../catalog.js";
import { DAY_MS } from "../config.js";
import { dbNow, one, transact, type Db } from "../db.js";
import { HttpError, parse } from "../http.js";
import type { RateLimiter } from "../limits.js";
import { requestDeadline, type Deadline } from "./deadline.js";
import { lookupSession, type Session } from "./session-lookup.js";

export type { Session };

const SESSION_TTL_SECONDS = (365 * DAY_MS) / 1000;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function authenticate(db: Db, token: unknown, deadline?: Deadline): Promise<Session> {
  const parsed = SessionToken.safeParse(token);
  if (!parsed.success) throw new HttpError(401, "unauthorized");
  return admitAuthenticated(db, deadline, async (lookupDb) => {
    const session = await lookupSession(lookupDb, digest(parsed.data), deadline);
    if (!session || session.expiresAt <= session.checkedAt) throw new HttpError(401, "unauthorized");
    return session;
  });
}

function requestSession(pool: Pool, request: FastifyRequest): Promise<Session> {
  const token = /^Bearer ([^ ]+)$/i.exec(request.headers.authorization ?? "")?.[1];
  return authenticate(pool, token, requestDeadline(request));
}

export function viewer(pool: Pool, request: FastifyRequest): Promise<string> {
  return requestSession(pool, request).then((session) => session.accountId);
}

export function registerAuth(app: FastifyInstance, pool: Pool, rate: RateLimiter): void {
  app.post("/v1/accounts", async (request, reply) => {
    const body = parse(RegisterRequest, request.body);
    if (containsObviousNameOrPlace(body.handle)) throw new HttpError(400, "invalid_request");
    await rate.check("registerGlobal", "all");
    const installId = body.installId.toLowerCase();
    await rate.check("register", installId);
    // Only the hash goes to the database, so no statement, error or log of it can show the id.
    const installHash = digest(installId);
    const result = await transact(pool, async (db) => {
      const accountId = newOpaqueId("acct");
      const sessionToken = `yr1_${randomBytes(32).toString("base64url")}`;
      const expiresAt = new Date((await dbNow(db)).getTime() + SESSION_TTL_SECONDS * 1000);
      const inserted = await one(db, `
        INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
        VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT DO NOTHING RETURNING id
      `, [accountId, installHash, body.handle, body.clientVersion, body.acceptedTermsVersion]);
      if (!inserted) throw new HttpError(409, "conflict");
      await db.query("INSERT INTO sessions VALUES ($1, $2, $3)", [digest(sessionToken), accountId, expiresAt]);
      return RegisterResponse.parse({
        accountId, handle: body.handle, sessionToken, expiresAt: expiresAt.toISOString(), ageAssurance: "declared",
      });
    });
    return reply.header("cache-control", "no-store").code(201).send(result);
  });

  app.post("/v1/session/renew", async (request, reply) => {
    if (request.body !== undefined) throw new HttpError(400, "invalid_request");
    const session = await requestSession(pool, request);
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
    const session = await requestSession(pool, request);
    await pool.query("DELETE FROM sessions WHERE token_hash = $1", [session.tokenHash]);
    return reply.header("cache-control", "no-store").code(204).send();
  });
}
