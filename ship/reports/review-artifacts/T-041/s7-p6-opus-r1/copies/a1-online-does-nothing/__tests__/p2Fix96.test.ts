/** @jest-environment node */
import { CredentialEgressRefused, installFetchGuard } from "../src/calls/fetchGuard";
import { SignalingError, connectRoom } from "../src/calls/liveKitSignaling";

/** T-015 phase 2 fix pass, slice 2d.1 (F-T-015-713, 715): behaviour beyond the reviewer's reproductions. */
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const JWT = ["synthetic", "room", "credential", "Z9"].join(".");

function guarded() {
  const sink = jest.fn(async () => new Response("{}"));
  const target = { fetch: sink as unknown as typeof fetch };
  installFetchGuard({ target, now: () => NOW }).protect(JWT, NOW + 60_000);
  return { sink, target };
}

describe("713 the egress guard inspects string bodies", () => {
  test.each([
    ["a plain string body", () => JWT],
    ["a url-encoded string body", () => `grant=${encodeURIComponent(JWT)}`],
    ["a URLSearchParams body", () => new URLSearchParams({ grant: JWT })],
  ])("refuses %s carrying the protected credential", async (_name, makeBody) => {
    const { sink, target } = guarded();
    await expect(target.fetch("https://example.invalid/x", { method: "POST", body: makeBody() as BodyInit })).rejects.toBeInstanceOf(CredentialEgressRefused);
    expect(sink).not.toHaveBeenCalled();
  });

  test("lets an unrelated body through and refuses nothing else", async () => {
    const { sink, target } = guarded();
    await target.fetch("https://example.invalid/x", { method: "POST", body: JSON.stringify({ hello: "world" }) });
    expect(sink).toHaveBeenCalledTimes(1);
  });

  test("a refusal never carries the body or the credential", async () => {
    const { target } = guarded();
    const failure = await target.fetch("https://example.invalid/x", { method: "POST", body: JWT }).catch((error: unknown) => error);
    expect(String((failure as Error).message)).toBe("credential_egress_refused");
  });
});

describe("715 the signaling adapter accepts only a plain origin", () => {
  const base = { environment: "production" as const, token: "synthetic", expiresAtMs: NOW + 30_000, signal: new AbortController().signal, guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, now: () => NOW };

  test.each(["wss://rtc.example.test/path", "wss://rtc.example.test/a/b", "wss://rtc.example.test//"])("refuses %s before SDK entry", async (serverUrl) => {
    const connect = jest.fn(async () => undefined);
    const failure = await connectRoom({ ...base, room: { connect }, serverUrl }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SignalingError);
    expect((failure as SignalingError).code).toBe("insecure_signaling");
    expect(connect).not.toHaveBeenCalled();
  });

  test.each(["wss://rtc.example.test", "wss://rtc.example.test/"])("accepts the canonical origin %s", async (serverUrl) => {
    const connect = jest.fn(async () => undefined);
    await connectRoom({ ...base, room: { connect }, serverUrl });
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
