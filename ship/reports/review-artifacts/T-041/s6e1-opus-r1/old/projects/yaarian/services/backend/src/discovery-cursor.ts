import { createHmac, timingSafeEqual } from "node:crypto";

import { AccountId, type DiscoveryQuery } from "@yaarian/shared";

import { HttpError, parse } from "./http.js";

function sign(key: string, viewer: string, query: DiscoveryQuery, position: string): Buffer {
  const interests = [...new Set(query.interests)].sort();
  const languages = [...new Set(query.languages)].sort();
  return createHmac("sha256", key).update(JSON.stringify([1, viewer, interests, languages, position])).digest();
}

export function encodeCursor(key: string, viewer: string, query: DiscoveryQuery, position: string): string {
  return Buffer.concat([Buffer.from(position, "ascii"), sign(key, viewer, query, position)]).toString("base64url");
}

export function decodeCursor(key: string, viewer: string, query: DiscoveryQuery, cursor: string): string {
  const data = Buffer.from(cursor, "base64url");
  if (data.length <= 32 || data.toString("base64url") !== cursor) throw new HttpError(400, "invalid_request");
  const position = parse(AccountId, data.subarray(0, -32).toString("latin1"));
  if (!timingSafeEqual(data.subarray(-32), sign(key, viewer, query, position))) throw new HttpError(400, "invalid_request");
  return position;
}
