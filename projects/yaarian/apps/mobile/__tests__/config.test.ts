import { DEV_BACKEND_ORIGIN, resolveBackendOrigins } from "../src/config";

describe("backend origin validation (M2)", () => {
  it("accepts a canonical https DNS origin in the production environment and derives the wss event origin from it", () => {
    expect(resolveBackendOrigins("https://api.yaarian.example", "production")).toEqual({
      ok: true,
      http: "https://api.yaarian.example",
      ws: "wss://api.yaarian.example",
    });
  });

  it("rejects an insecure http DNS origin in the production environment", () => {
    expect(resolveBackendOrigins("http://api.yaarian.example", "production")).toMatchObject({ ok: false });
  });

  it("rejects a secure IP-literal origin in the production environment", () => {
    expect(resolveBackendOrigins("https://203.0.113.5", "production")).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("https://[2001:db8::1]", "production")).toMatchObject({ ok: false });
  });

  it("rejects https loopback / localhost in the production environment", () => {
    expect(resolveBackendOrigins("https://127.0.0.1", "production")).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("https://localhost", "production")).toMatchObject({ ok: false });
  });

  it("has no default in the production environment: a missing or empty address fails closed", () => {
    expect(resolveBackendOrigins(undefined, "production")).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("", "production")).toMatchObject({ ok: false });
  });

  it("rejects credentials, paths, queries and fragments", () => {
    for (const raw of [
      "https://user:pw@api.yaarian.example", // pragma: allowlist secret
      "https://api.yaarian.example/v1",
      "https://api.yaarian.example?x=1",
      "https://api.yaarian.example#frag",
    ]) {
      expect(resolveBackendOrigins(raw, "production")).toMatchObject({ ok: false });
    }
  });

  it("uses the loopback http default only in the development environment, with a ws event origin", () => {
    expect(resolveBackendOrigins(undefined, "development")).toEqual({ ok: true, http: DEV_BACKEND_ORIGIN, ws: "ws://127.0.0.1:3000" });
    expect(resolveBackendOrigins("http://127.0.0.1:3000", "development")).toMatchObject({ ok: true });
  });

  it("does not let a development build reach a non-loopback host over http", () => {
    expect(resolveBackendOrigins("http://api.yaarian.example", "development")).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("http://192.168.1.20:3000", "development")).toMatchObject({ ok: false });
  });

  it("still accepts a secure DNS origin in the development environment", () => {
    expect(resolveBackendOrigins("https://api.yaarian.example", "development")).toMatchObject({ ok: true, ws: "wss://api.yaarian.example" });
  });
});
