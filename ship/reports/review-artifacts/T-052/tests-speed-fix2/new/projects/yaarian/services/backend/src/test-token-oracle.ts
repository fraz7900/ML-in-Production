// Test-only oracle for a LiveKit room token minted by POST /v1/calls/:id/token (design section 4, oracle 107; H-104 in
// call-refs-reports.test.ts). A mint made while another request is parked must equal its idle twin in what it signs: the header, every
// claim, the presence of every time claim and the signed LIFETIME relative to the request's own time. Only the absolute times and the
// unique id (`jti`) may differ, and each of those is checked against its own request (F-T-029-2302).
import { expect } from "vitest";

export interface TokenReply { statusCode: number; json: () => unknown }

// Time claims: their values vary with the request time, so they are compared relative to it, never dropped.
const TIME_CLAIMS = ["exp", "nbf", "iat"];
// The unique token id: generated, so only its presence is compared.
const GENERATED_CLAIMS = ["jti"];
// The mint clamps the lifetime to 60 s.
const TOKEN_TTL_CLAMP_MS = 60_000;
// exp, nbf and iat are whole seconds taken from a clock that is not the test's: each side of a comparison carries up to 1 s of rounding.
const ROUNDING_MS = 1_000;
const LIFETIME_TOLERANCE_MS = 2 * ROUNDING_MS;
const segmentOf = (token: string, index: number) => JSON.parse(Buffer.from(token.split(".")[index]!, "base64url").toString("utf8")) as Record<string, unknown>;

export interface TokenView {
  status: number;
  keys: string[];
  serverUrl: string;
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
  // Which of exp, nbf, iat and jti the token carries.
  present: string[];
  // exp minus the moment the request was sent: the signed lifetime, comparable between requests made at different times.
  lifetimeMs: number;
}

export function tokenView(reply: TokenReply, sentAt: number, receivedAt: number): TokenView {
  const body = reply.json() as { token: string; serverUrl: string; expiresAt: string };
  const header = segmentOf(body.token, 0);
  const payload = segmentOf(body.token, 1);
  const expiresMs = Number(payload.exp) * 1000;
  expect(expiresMs).toBeGreaterThanOrEqual(sentAt - ROUNDING_MS);
  expect(expiresMs).toBeLessThanOrEqual(receivedAt + TOKEN_TTL_CLAMP_MS + ROUNDING_MS);
  expect(body.expiresAt).toBe(new Date(expiresMs).toISOString());
  // nbf and iat, when present, are this request's own signing time.
  for (const name of ["nbf", "iat"]) {
    if (!(name in payload)) continue;
    const at = Number(payload[name]) * 1000;
    expect(at, `${name} is not this request's time`).toBeGreaterThanOrEqual(sentAt - ROUNDING_MS);
    expect(at, `${name} is not this request's time`).toBeLessThanOrEqual(receivedAt + ROUNDING_MS);
  }
  const claims = Object.fromEntries(Object.entries(payload).filter(([name]) => ![...TIME_CLAIMS, ...GENERATED_CLAIMS].includes(name)));
  const present = [...TIME_CLAIMS, ...GENERATED_CLAIMS].filter((name) => name in payload).sort();
  return { status: reply.statusCode, keys: Object.keys(body).sort(), serverUrl: body.serverUrl, header, claims, present,
    lifetimeMs: expiresMs - sentAt };
}

export async function timedToken(send: () => Promise<TokenReply>): Promise<TokenView> {
  const sentAt = Date.now();
  const reply = await send();
  return tokenView(reply, sentAt, Date.now());
}

export function expectSameToken(parked: TokenView, twin: TokenView): void {
  const { lifetimeMs: parkedLifetime, ...parkedRest } = parked;
  const { lifetimeMs: twinLifetime, ...twinRest } = twin;
  expect(parkedRest).toEqual(twinRest);
  expect(Math.abs(parkedLifetime - twinLifetime), `signed lifetime ${parkedLifetime} ms against the twin's ${twinLifetime} ms`)
    .toBeLessThanOrEqual(LIFETIME_TOLERANCE_MS);
}
