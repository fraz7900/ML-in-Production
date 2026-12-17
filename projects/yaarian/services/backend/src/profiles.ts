import { AccountId, DiscoveryPage, DiscoveryQuery, ProfileCard } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";

import { viewer } from "./auth/routes.js";
import { usesCatalog } from "./catalog.js";
import { one } from "./db.js";
import { HttpError, param, parse, requireSame } from "./http.js";

const PROFILE = 'id AS "accountId", handle, interests, languages';
const NO_BLOCK = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))`;

export function registerProfiles(app: FastifyInstance, pool: Pool): void {
  app.get("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    return ProfileCard.parse(await one(pool, `SELECT ${PROFILE} FROM accounts WHERE id = $1`, [id]));
  });

  app.put("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    const body = parse(ProfileCard, request.body);
    requireSame(body.accountId, id);
    if (!usesCatalog(body.interests, body.languages)) throw new HttpError(400, "invalid_request");
    const row = await one(pool, `
      UPDATE accounts SET interests = $3, languages = $4
      WHERE id = $1 AND handle = $2 AND status = 'active' RETURNING ${PROFILE}
    `, [id, body.handle, body.interests, body.languages]);
    if (!row) throw new HttpError(400, "invalid_request");
    return ProfileCard.parse(row);
  });

  app.get("/v1/profiles/:accountId", async (request) => {
    const id = await viewer(pool, request);
    const other = param(request, "accountId", AccountId);
    const row = await one(pool, `
      SELECT ${PROFILE} FROM accounts WHERE id = $2 AND status = 'active' AND declared_adult AND ${NO_BLOCK}
    `, [id, other]);
    if (!row) throw new HttpError(404, "not_found");
    return ProfileCard.parse(row);
  });

  app.get("/v1/discovery", async (request) => {
    const id = await viewer(pool, request);
    const raw = { ...request.query as Record<string, unknown> };
    for (const key of ["interests", "languages"]) {
      if (typeof raw[key] === "string") raw[key] = [raw[key]];
    }
    if (typeof raw.limit === "string" && /^\d+$/.test(raw.limit)) raw.limit = Number(raw.limit);
    const query = parse(DiscoveryQuery, raw);
    if (!usesCatalog(query.interests, query.languages)) throw new HttpError(400, "invalid_request");
    const cursor = query.cursor === undefined ? null : parse(AccountId, query.cursor);
    const { rows } = await pool.query<ProfileCard>(`
      SELECT ${PROFILE} FROM accounts
      WHERE id <> $1 AND status = 'active' AND declared_adult AND ${NO_BLOCK}
        AND ($2::text IS NULL OR id COLLATE "C" > $2)
        AND (cardinality($3::text[]) = 0 OR interests && $3)
        AND (cardinality($4::text[]) = 0 OR languages && $4)
      ORDER BY id COLLATE "C" LIMIT $5
    `, [id, cursor, query.interests, query.languages, query.limit + 1]);
    const items = rows.slice(0, query.limit);
    return DiscoveryPage.parse({ items, nextCursor: rows.length > query.limit ? items.at(-1)!.accountId : null });
  });
}
