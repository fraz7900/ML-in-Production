// T-053 S1b: `GET /v1/account/status`, the one thing besides renewal and sign-out that a suspended or banned person may do.
// One's own row only, and no word of who or what led to it (the contract: shared `account-status.ts`).
import { AccountStatusView } from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { one } from "../db.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { requestSession } from "./routes.js";

interface StatusRow { status: "active" | "suspended" | "banned"; until: Date | null; reason: string | null }

export function registerAccountStatus(app: FastifyInstance, { pool, rate }: Services): void {
  const noStore = { onRequest: async (_: FastifyRequest, reply: FastifyReply) => {
    reply.header("cache-control", "no-store");
  } };

  app.get("/v1/account/status", noStore, async (request) => {
    const session = await requestSession(pool, request, { whileSuspended: true });
    await rate.check("accountStatus", session.accountId);
    const row = await one<StatusRow>(pool, `SELECT status, suspended_until AS until, status_reason AS reason
      FROM accounts WHERE id = $1 AND status <> 'closed'`, [session.accountId]);
    // Closed since the sign-in was checked.
    if (!row) throw new HttpError(401, "unauthorized");
    const reason = row.reason ?? "rules";
    return AccountStatusView.parse(row.status === "active" ? { status: row.status }
      : row.status === "banned" ? { status: row.status, reason }
        : { status: row.status, until: row.until?.toISOString() ?? null, reason });
  });
}
