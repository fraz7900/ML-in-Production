import { createHash, randomBytes } from "node:crypto";

import {
  RegisterRequest, RegisterResponse, SessionToken, newOpaqueId,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { containsObviousNameOrPlace } from "../catalog.js";
import { DAY_MS } from "../config.js";
import { dbNow, one, transact, type Db } from "../db.js";
import { HttpError, parse } from "../http.js";
import type { RateLimiter } from "../limits.js";

export interface Session {
  accountId: string;
  expiresAt: Date;
  tokenHash: string;
  checkedAt: Date;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function authenticate(pool: Db, token: unknown, lockSession = false): Promise<Session> {
  const parsed = SessionToken.safeParse(token);
  if (!parsed.success) throw new HttpError(401, "unauthorized");
  const session = await one<Session>(pool, `
    SELECT account_id AS "accountId", expires_at AS "expiresAt", token_hash AS "tokenHash", clock_timestamp() AS "checkedAt"
    FROM sessions JOIN accounts ON accounts.id = sessions.account_id
    WHERE token_hash = $1 AND expires_at > clock_timestamp() AND accounts.status = 'active'
    ${lockSession ? "FOR SHARE OF sessions" : ""}
  `, [digest(parsed.data)]);
  if (!session) throw new HttpError(401, "unauthorized");
  return session;
}

export function viewer(pool: Pool, request: FastifyRequest): Promise<string> {
  const token = /^Bearer ([^ ]+)$/i.exec(request.headers.authorization ?? "")?.[1];
  return authenticate(pool, token).then((session) => session.accountId);
}

export function registerAuth(app: FastifyInstance, pool: Pool, rate: RateLimiter): void {
  app.post("/v1/accounts", async (request, reply) => {
    await rate.check("registerGlobal", "all");
    const body = parse(RegisterRequest, request.body);
    if (containsObviousNameOrPlace(body.handle)) throw new HttpError(400, "invalid_request");
    await rate.check("register", body.installId.toLowerCase());
    const result = await transact(pool, async (db) => {
      const accountId = newOpaqueId("acct");
      const sessionToken = `yr1_${randomBytes(32).toString("base64url")}`;
      const expiresAt = new Date((await dbNow(db)).getTime() + 30 * DAY_MS);
      const inserted = await one(db, `
        INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
        VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT DO NOTHING RETURNING id
      `, [accountId, body.installId, body.handle, body.clientVersion, body.acceptedTermsVersion]);
      if (!inserted) throw new HttpError(409, "conflict");
      await db.query("INSERT INTO sessions VALUES ($1, $2, $3)", [digest(sessionToken), accountId, expiresAt]);
      return RegisterResponse.parse({
        accountId, handle: body.handle, sessionToken, expiresAt: expiresAt.toISOString(), ageAssurance: "declared",
      });
    });
    return reply.header("cache-control", "no-store").code(201).send(result);
  });
}
