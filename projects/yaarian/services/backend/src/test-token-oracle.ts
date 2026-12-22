// Test-only oracle for a LiveKit room token minted by POST /v1/calls/:id/token (design section 4, oracle 107; H-104 in
// call-refs-reports.test.ts). A mint made while another request is parked must equal its idle twin in what it signs.
import { expect } from "vitest";

export interface TokenReply { statusCode: number; json: () => unknown }

// The claims that vary with the request time only; every other claim must be equal between the twin and the parked mint.
const TIME_CLAIMS = ["exp", "nbf", "iat", "jti"];
// The mint clamps the lifetime to 60 s.
const TOKEN_TTL_CLAMP_MS = 60_000;
const segmentOf = (token: string, index: number) => JSON.parse(Buffer.from(token.split(".")[index]!, "base64url").toString("utf8")) as Record<string, unknown>;

export interface TokenView {
  status: number;
  keys: string[];
  serverUrl: string;
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
}

export function tokenView(reply: TokenReply, sentAt: number, receivedAt: number): TokenView {
  const body = reply.json() as { token: string; serverUrl: string; expiresAt: string };
  const header = segmentOf(body.token, 0);
  const payload = segmentOf(body.token, 1);
  const expiresMs = Number(payload.exp) * 1000;
  expect(expiresMs).toBeGreaterThanOrEqual(sentAt - 1_000);
  expect(expiresMs).toBeLessThanOrEqual(receivedAt + TOKEN_TTL_CLAMP_MS + 1_000);
  expect(body.expiresAt).toBe(new Date(expiresMs).toISOString());
  const claims = Object.fromEntries(Object.entries(payload).filter(([name]) => !TIME_CLAIMS.includes(name)));
  return { status: reply.statusCode, keys: Object.keys(body).sort(), serverUrl: body.serverUrl, header, claims };
}

export async function timedToken(send: () => Promise<TokenReply>): Promise<TokenView> {
  const sentAt = Date.now();
  const reply = await send();
  return tokenView(reply, sentAt, Date.now());
}

export function expectSameToken(parked: TokenView, twin: TokenView): void {
  expect(parked).toEqual(twin);
}
