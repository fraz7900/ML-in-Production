import {
  AccountId, DiscoveryPage, DiscoveryQuery, InterestSlug, LanguageCode, ProfileCard, ProfileUpdate, StoredBio,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { viewer } from "./auth/routes.js";
import { INTERESTS, LANGUAGES, usesCatalog } from "./catalog.js";
import { one, visibleProfileSql } from "./db.js";
import { decodeCursor, encodeCursor } from "./discovery-cursor.js";
import { HttpError, param, parse } from "./http.js";

import type { Services } from "./services.js";

const PROFILE = 'id AS "accountId", handle, interests, languages, bio';
// Which accounts `$1` sees, in discovery and as a profile alike.
const VISIBLE = visibleProfileSql("$1", "accounts");
type CardRow = Omit<ProfileCard, "bio"> & { bio: string };
// A card carries a bio only when there is one. A stored one that a reply cannot carry is left out, not an error: one bad
// row must not take away a whole page of people.
function cardOf({ bio, ...row }: CardRow): ProfileCard {
  return ProfileCard.parse({ ...row, ...StoredBio.safeParse(bio).success && { bio } });
}
const Catalog = z.strictObject({ interests: z.array(InterestSlug), languages: z.array(LanguageCode) });

export function registerProfiles(app: FastifyInstance, { pool, config, rate }: Services): void {
  const catalog = Catalog.parse({ interests: INTERESTS, languages: LANGUAGES });
  app.get("/v1/catalog", async () => catalog);

  app.get("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    // F-T-048-142: the account may have stopped being active since its sign-in was checked. A closed one can already
    // carry its internal handle, so only an active row is turned into a reply; the others end as their sign-in does.
    const row = await one<CardRow & { profileSet: boolean }>(pool, `
      SELECT ${PROFILE}, profile_set AS "profileSet" FROM accounts WHERE id = $1 AND status = 'active'`, [id]);
    if (!row) throw new HttpError(401, "unauthorized");
    const { profileSet, ...card } = row;
    if (!profileSet) throw new HttpError(404, "not_found");
    return cardOf(card);
  });

  app.put("/v1/me/profile", async (request) => {
    const id = await viewer(pool, request);
    const body = parse(ProfileUpdate, request.body);
    if (!usesCatalog(body.interests, body.languages)) throw new HttpError(400, "invalid_request");
    // Only a write that changes the bio is counted: an app that knows no bio is held by nothing new.
    if (body.bio !== undefined) await rate.check("bioWrites", id);
    // Without the key the bio stays; `null` empties it.
    const row = await one<CardRow>(pool, `
      UPDATE accounts SET interests = $2, languages = $3, profile_set = true, bio = COALESCE($4, bio)
      WHERE id = $1 AND status = 'active' RETURNING ${PROFILE}
    `, [id, body.interests, body.languages, body.bio === null ? "" : body.bio]);
    if (!row) throw new HttpError(401, "unauthorized");
    return cardOf(row);
  });

  app.get("/v1/profiles/:accountId", async (request) => {
    const id = await viewer(pool, request);
    await rate.check("profileReads", id);
    const other = param(request, "accountId", AccountId);
    const row = await one<CardRow>(pool, `
      SELECT ${PROFILE} FROM accounts WHERE id = $2 AND ${VISIBLE}
    `, [id, other]);
    if (!row) throw new HttpError(404, "not_found");
    return cardOf(row);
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
    const { rows } = await pool.query<CardRow>(`
      SELECT ${PROFILE} FROM accounts
      WHERE id <> $1 AND ${VISIBLE}
        AND ($2::text IS NULL OR id COLLATE "C" > $2)
        AND (cardinality($3::text[]) = 0 OR interests && $3)
        AND (cardinality($4::text[]) = 0 OR languages && $4)
      ORDER BY id COLLATE "C" LIMIT $5
    `, [id, cursor, query.interests, query.languages, query.limit + 1]);
    const items = rows.slice(0, query.limit).map(cardOf);
    return DiscoveryPage.parse({ items, nextCursor: rows.length > query.limit ? encodeCursor(key, id, query, items.at(-1)!.accountId) : null });
  });
}
