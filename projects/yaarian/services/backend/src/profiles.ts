import {
  AccountId, DiscoveryPage, DiscoveryQuery, InterestSlug, LanguageCode, MAX_INTERESTS, MAX_LANGUAGES, ProfileCard,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { viewer } from "./auth/routes.js";
import { INTERESTS, LANGUAGES, usesCatalog } from "./catalog.js";
import { lineBlockedSql, one, shownSql } from "./db.js";
import { decodeCursor, encodeCursor } from "./discovery-cursor.js";
import { HttpError, param, parse } from "./http.js";

import type { Services } from "./services.js";

const PROFILE = 'id AS "accountId", handle, interests, languages';
// Which accounts `$1` sees, in discovery and as a profile alike.
const VISIBLE = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))
  AND NOT ${lineBlockedSql("$1", "accounts.id")} AND ${shownSql("$1", "accounts.id")}`;
const ProfileUpdate = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
});
const Catalog = z.strictObject({ interests: z.array(InterestSlug), languages: z.array(LanguageCode) });

export function registerProfiles(app: FastifyInstance, { pool, config, rate }: Services): void {
  const catalog = Catalog.parse({ interests: INTERESTS, languages: LANGUAGES });
  app.get("/v1/catalog", async () => catalog);

  app.get("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    // F-T-048-142: the account may have stopped being active since its sign-in was checked. A closed one can already
    // carry its internal handle, so only an active row is turned into a reply; the others end as their sign-in does.
    const row = await one<{ profileSet: boolean }>(pool, `
      SELECT ${PROFILE}, profile_set AS "profileSet" FROM accounts WHERE id = $1 AND status = 'active'`, [id]);
    if (!row) throw new HttpError(401, "unauthorized");
    const { profileSet, ...card } = row;
    if (!profileSet) throw new HttpError(404, "not_found");
    return ProfileCard.parse(card);
  });

  app.put("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    const body = parse(ProfileUpdate, request.body);
    if (!usesCatalog(body.interests, body.languages)) throw new HttpError(400, "invalid_request");
    const row = await one(pool, `
      UPDATE accounts SET interests = $2, languages = $3, profile_set = true
      WHERE id = $1 AND status = 'active' RETURNING ${PROFILE}
    `, [id, body.interests, body.languages]);
    if (!row) throw new HttpError(401, "unauthorized");
    return ProfileCard.parse(row);
  });

  app.get("/v1/profiles/:accountId", async (request) => {
    const id = await viewer(pool, request);
    await rate.check("profileReads", id);
    const other = param(request, "accountId", AccountId);
    const row = await one(pool, `
      SELECT ${PROFILE} FROM accounts WHERE id = $2 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE}
    `, [id, other]);
    if (!row) throw new HttpError(404, "not_found");
    return ProfileCard.parse(row);
  });

  app.get("/v1/discovery", async (request) => {
    const id = await viewer(pool, request);
    await rate.check("discovery", id);
    const raw = { ...request.query as Record<string, unknown> };
    for (const key of ["interests", "languages"]) {
      if (typeof raw[key] === "string") raw[key] = [raw[key]];
    }
    if (typeof raw.limit === "string" && /^\d+$/.test(raw.limit)) raw.limit = Number(raw.limit);
    const query = parse(DiscoveryQuery, raw);
    if (!usesCatalog(query.interests, query.languages)) throw new HttpError(400, "invalid_request");
    const key = config.DISCOVERY_CURSOR_SECRET;
    const cursor = query.cursor === undefined ? null : decodeCursor(key, id, query, query.cursor);
    const { rows } = await pool.query<ProfileCard>(`
      SELECT ${PROFILE} FROM accounts
      WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE}
        AND ($2::text IS NULL OR id COLLATE "C" > $2)
        AND (cardinality($3::text[]) = 0 OR interests && $3)
        AND (cardinality($4::text[]) = 0 OR languages && $4)
      ORDER BY id COLLATE "C" LIMIT $5
    `, [id, cursor, query.interests, query.languages, query.limit + 1]);
    const items = rows.slice(0, query.limit);
    return DiscoveryPage.parse({ items, nextCursor: rows.length > query.limit ? encodeCursor(key, id, query, items.at(-1)!.accountId) : null });
  });
}
