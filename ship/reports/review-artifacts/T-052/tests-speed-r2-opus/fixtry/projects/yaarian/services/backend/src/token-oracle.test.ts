// F-T-029-2302 (PR #162 round 2, Astra pr162-r2-astra-exp.py and Opus mutants T2/T2b): the H-104 token oracle must compare the
// signed LIFETIME of the parked mint with its idle twin's, relative to each request's own time, and check nbf and iat against that
// request's time and the presence of every claim. These cases drive the oracle with synthetic tokens, so they need no database.
import { describe, expect, it } from "vitest";

import { expectSameToken, tokenView, type TokenReply } from "./test-token-oracle.js";

const T0 = 1_800_000_000_000;
const LATENCY_MS = 40;
const SERVER_URL = "wss://livekit.example.test";
interface Spec {
  sentAt: number;
  lifetimeS?: number;
  nbfOffsetS?: number | null;
  iatOffsetS?: number | null;
  video?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  expiresAtOffsetMs?: number;
}

// A reply whose token is signed at `sentAt`: exp = sentAt + lifetime, nbf = iat = sentAt (seconds), unless the spec says otherwise.
function mint(spec: Spec): { reply: TokenReply; sentAt: number; receivedAt: number } {
  const nowS = Math.floor(spec.sentAt / 1000);
  const payload: Record<string, unknown> = {
    iss: "key", sub: "identity-v", name: "handle",
    video: spec.video ?? { room: "call_1", roomJoin: true, canSubscribe: true, canPublish: true },
    exp: nowS + (spec.lifetimeS ?? 60), ...spec.extra,
  };
  if (spec.nbfOffsetS !== null) payload.nbf = nowS + (spec.nbfOffsetS ?? 0);
  if (spec.iatOffsetS !== null && spec.iatOffsetS !== undefined) payload.iat = nowS + spec.iatOffsetS;
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${part({ alg: "HS256", typ: "JWT" })}.${part(payload)}.signature`;
  const expiresAt = new Date(Number(payload.exp) * 1000 + (spec.expiresAtOffsetMs ?? 0)).toISOString();
  return { reply: { statusCode: 200, json: () => ({ token, serverUrl: SERVER_URL, expiresAt }) }, sentAt: spec.sentAt, receivedAt: spec.sentAt + LATENCY_MS };
}
const view = (spec: Spec) => { const m = mint(spec); return tokenView(m.reply, m.sentAt, m.receivedAt); };
// The idle twin is made at T0; the parked mint 7 s later (a different second, so absolute times differ and only relative ones match).
const twin = (extra: Partial<Spec> = {}) => view({ sentAt: T0, ...extra });
const parked = (spec: Partial<Spec> = {}) => view({ sentAt: T0 + 7_000, ...spec });

describe("token oracle (H-104)", () => {
  it("accepts a parked mint that differs from its twin only by its own request time", () => {
    expect(() => expectSameToken(parked(), twin())).not.toThrow();
  });

  it("accepts the rounding of whole-second exp and nbf (1 s)", () => {
    expect(() => expectSameToken(view({ sentAt: T0 + 7_900, lifetimeS: 59 }), twin())).not.toThrow();
  });

  it.each([5, 10, 15, 45])("rejects a parked token signed for %i s against the twin's 60 s (Opus T2/T2b, Astra exp)", (lifetimeS) => {
    expect(() => expectSameToken(parked({ lifetimeS }), twin())).toThrow();
  });

  it("rejects a parked lifetime 3 s off the twin's (outside the 2 s rounding)", () => {
    expect(() => expectSameToken(parked({ lifetimeS: 57 }), twin())).toThrow();
  });

  it("rejects a parked nbf that is not this request's own time", () => {
    expect(() => expectSameToken(parked({ nbfOffsetS: -30 }), twin())).toThrow();
    expect(() => expectSameToken(parked({ nbfOffsetS: 30 }), twin())).toThrow();
  });

  it("rejects a parked iat that is not this request's own time", () => {
    expect(() => expectSameToken(parked({ iatOffsetS: -30 }), twin({ iatOffsetS: 0 }))).toThrow();
  });

  it("rejects a parked token that lacks nbf or iat while the twin has it, and one that adds it", () => {
    expect(() => expectSameToken(parked({ nbfOffsetS: null }), twin())).toThrow();
    expect(() => expectSameToken(parked({ iatOffsetS: null }), twin({ iatOffsetS: 0 }))).toThrow();
    expect(() => expectSameToken(parked({ iatOffsetS: 0 }), twin({ iatOffsetS: null }))).toThrow();
  });

  it("rejects a parked token whose expiresAt is not its signed exp", () => {
    expect(() => parked({ expiresAtOffsetMs: 5_000 })).toThrow();
  });

  it("rejects a different signed grant (Astra's canSubscribe mutant) and an extra claim", () => {
    const video = { room: "call_1", roomJoin: true, canSubscribe: false, canPublish: true };
    expect(() => expectSameToken(parked({ video }), twin())).toThrow();
    expect(() => expectSameToken(parked({ extra: { metadata: "x" } }), twin())).toThrow();
  });
});
