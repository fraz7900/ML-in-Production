import { DEV_BACKEND_ORIGIN, resolveBackendOrigins } from "../src/config";

describe("backend origin validation (M2)", () => {
  it("accepts a canonical https DNS origin in production and derives the wss event origin from it", () => {
    expect(resolveBackendOrigins("https://api.yaarian.example", false)).toEqual({
      ok: true,
      http: "https://api.yaarian.example",
      ws: "wss://api.yaarian.example",
    });
  });

  it("rejects an insecure http DNS origin in production", () => {
    expect(resolveBackendOrigins("http://api.yaarian.example", false)).toMatchObject({ ok: false });
  });

  it("rejects a secure IP-literal origin in production", () => {
    expect(resolveBackendOrigins("https://203.0.113.5", false)).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("https://[2001:db8::1]", false)).toMatchObject({ ok: false });
  });

  it("rejects https loopback / localhost in production", () => {
    expect(resolveBackendOrigins("https://127.0.0.1", false)).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("https://localhost", false)).toMatchObject({ ok: false });
  });

  it("has no default in production: a missing or empty address fails closed", () => {
    expect(resolveBackendOrigins(undefined, false)).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("", false)).toMatchObject({ ok: false });
  });

  it("rejects credentials, paths, queries and fragments", () => {
    for (const raw of [
      "https://user:pw@api.yaarian.example", // pragma: allowlist secret
      "https://api.yaarian.example/v1",
      "https://api.yaarian.example?x=1",
      "https://api.yaarian.example#frag",
    ]) {
      expect(resolveBackendOrigins(raw, false)).toMatchObject({ ok: false });
    }
  });

  it("uses the loopback http default only in a development build, with a ws event origin", () => {
    expect(resolveBackendOrigins(undefined, true)).toEqual({ ok: true, http: DEV_BACKEND_ORIGIN, ws: "ws://127.0.0.1:3000" });
    expect(resolveBackendOrigins("http://127.0.0.1:3000", true)).toMatchObject({ ok: true });
  });

  it("does not let a development build reach a non-loopback host over http", () => {
    expect(resolveBackendOrigins("http://api.yaarian.example", true)).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("http://192.168.1.20:3000", true)).toMatchObject({ ok: false });
  });

  it("still accepts a secure DNS origin in a development build", () => {
    expect(resolveBackendOrigins("https://api.yaarian.example", true)).toMatchObject({ ok: true, ws: "wss://api.yaarian.example" });
  });
});
