import { ROOM_TOKEN_TTL_SECONDS } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { createCallApi } from "../src/calls/callApi";
import { MAX_ROOM_TOKEN_LIFETIME_MS, roomTokenLifetimeOk, roomTokenStillValid } from "../src/calls/roomTokenPolicy";
import type { AppEnvironment } from "../src/config";
import { CALL_ID, TOKEN, jsonResponse } from "../test-support/fixtures";

const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const JWT = "aaaa.bbbb.cccc";
const iso = (ms: number): string => new Date(ms).toISOString();

function fetchToken(
  environment: AppEnvironment | null,
  body: { serverUrl?: string; expiresInMs?: number },
): { result: Promise<unknown>; sent: () => number } {
  let sent = 0;
  const fetchImpl = (async () => {
    sent += 1;
    return jsonResponse({ token: JWT, serverUrl: body.serverUrl ?? "wss://rtc.example.test", expiresAt: iso(NOW + (body.expiresInMs ?? 30_000)) });
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const api = createCallApi(client, { environment, now: () => NOW });
  return { result: api.fetchRoomToken(CALL_ID), sent: () => sent };
}

describe("room token lifetime (PROJECT.md room-token exception, 60 s)", () => {
  it("keeps the shared constant and the app limit in step", () => {
    expect(MAX_ROOM_TOKEN_LIFETIME_MS).toBe(ROOM_TOKEN_TTL_SECONDS * 1000);
  });

  it.each([
    ["zero", 0, false],
    ["negative", -1, false],
    ["1 ms", 1, true],
    ["exactly 60 s", 60_000, true],
    ["60 s plus 1 ms", 60_001, false],
  ])("%s ahead", (_name, ahead, ok) => {
    expect(roomTokenLifetimeOk(NOW + ahead, NOW)).toBe(ok);
  });

  it("recheck: valid before expiry and invalid at equality", () => {
    expect(roomTokenStillValid(NOW + 1, NOW)).toBe(true);
    expect(roomTokenStillValid(NOW, NOW)).toBe(false);
    expect(roomTokenStillValid(NOW - 1, NOW)).toBe(false);
  });

  it("accepts a fresh token and returns its parts", async () => {
    const { result } = fetchToken("staging", { expiresInMs: 60_000 });
    await expect(result).resolves.toEqual({ token: JWT, serverUrl: "wss://rtc.example.test", expiresAtMs: NOW + 60_000 });
  });

  it.each([0, -1, 60_001])("rejects a token %d ms ahead with the lifetime error", async (ahead) => {
    const { result } = fetchToken("staging", { expiresInMs: ahead });
    await expect(result).rejects.toMatchObject({ kind: "lifetime" });
  });
});

describe("LiveKit server URL by build environment", () => {
  const accepted: readonly [AppEnvironment, string][] = [
    ["development", "ws://127.0.0.1:7880"],
    ["development", "ws://localhost:7880"],
    ["development", "ws://[::1]:7880"],
    ["test", "ws://127.0.0.1:7880"],
    ["staging", "wss://rtc.example.test"],
    ["production", "wss://rtc.example.test"],
    ["development", "wss://rtc.example.test"],
  ];
  it.each(accepted)("%s accepts %s", async (environment, serverUrl) => {
    const { result } = fetchToken(environment, { serverUrl });
    await expect(result).resolves.toMatchObject({ token: JWT });
  });

  const refused: readonly [AppEnvironment | null, string][] = [
    ["staging", "ws://127.0.0.1:7880"],
    ["production", "ws://127.0.0.1:7880"],
    ["production", "ws://localhost:7880"],
    ["staging", "wss://localhost"],
    ["production", "ws://rtc.example.test"],
    ["development", "ws://rtc.example.test"],
    ["development", "ws://192.0.2.10:7880"],
    ["production", "wss://192.0.2.10"],
    ["production", "wss://rtc.example.test/path"],
    ["production", `wss://${"name"}:${"word"}@rtc.example.test`],
    ["production", "not a url"],
    ["production", "https://rtc.example.test"],
    [null, "wss://rtc.example.test"],
    [null, "ws://127.0.0.1:7880"],
  ];
  it.each(refused)("%s refuses %s", async (environment, serverUrl) => {
    const { result } = fetchToken(environment, { serverUrl });
    await expect(result).rejects.toMatchObject({ kind: environment === null ? "policy" : "invalid_response" });
  });

  it("fails closed on an unknown environment without sending the token request", async () => {
    const { result, sent } = fetchToken(null, {});
    await expect(result).rejects.toMatchObject({ kind: "policy" });
    expect(sent()).toBe(0);
  });
});
