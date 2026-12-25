import { DEV_BACKEND_ORIGIN, allowsLoopback, resolveAppEnvironment, resolveBackendOrigins, type AppEnvironment } from "../src/config";

const LOOPBACK_HTTP = [DEV_BACKEND_ORIGIN, "http://localhost:3000", "http://[::1]:3000"];
const DNS_HTTPS = "https://api.yaarian.example";

describe("backend origin per deployment environment (PROJECT.md local-development rule)", () => {
  it.each(["staging", "production"] as const)("%s requires an https DNS origin and derives wss from it", (environment) => {
    expect(resolveBackendOrigins(DNS_HTTPS, environment)).toEqual({ ok: true, http: DNS_HTTPS, ws: "wss://api.yaarian.example" });
  });

  it.each(["staging", "production"] as const)("%s rejects loopback http, plain http DNS, IP literals and a missing address", (environment) => {
    for (const raw of [...LOOPBACK_HTTP, "http://api.yaarian.example", "https://203.0.113.5", "https://127.0.0.1", "https://localhost", undefined, ""]) {
      expect(resolveBackendOrigins(raw, environment)).toMatchObject({ ok: false });
    }
  });

  it.each(["development", "test"] as const)("%s allows loopback http and derives a ws event origin", (environment) => {
    expect(resolveBackendOrigins(undefined, environment)).toEqual({ ok: true, http: DEV_BACKEND_ORIGIN, ws: "ws://127.0.0.1:3000" });
    expect(resolveBackendOrigins("http://localhost:3000", environment)).toMatchObject({ ok: true, ws: "ws://localhost:3000" });
  });

  it.each(["development", "test"] as const)("%s still refuses a non-loopback host over http", (environment) => {
    expect(resolveBackendOrigins("http://api.yaarian.example", environment)).toMatchObject({ ok: false });
    expect(resolveBackendOrigins("http://192.168.1.20:3000", environment)).toMatchObject({ ok: false });
  });

  it("only development and test may use loopback", () => {
    const all: AppEnvironment[] = ["development", "test", "staging", "production"];
    expect(all.filter(allowsLoopback)).toEqual(["development", "test"]);
  });
});

describe("app environment selection", () => {
  it("defaults to development in a dev build and to production in a release build", () => {
    expect(resolveAppEnvironment(undefined, true)).toBe("development");
    expect(resolveAppEnvironment("", false)).toBe("production");
  });

  it("accepts the four names", () => {
    expect(resolveAppEnvironment("staging", false)).toBe("staging");
    expect(resolveAppEnvironment("production", false)).toBe("production");
    expect(resolveAppEnvironment("test", true)).toBe("test");
  });

  it("fails closed: an unknown name, or a release build claiming development or test", () => {
    expect(resolveAppEnvironment("prod", false)).toBeNull();
    expect(resolveAppEnvironment("development", false)).toBeNull();
    expect(resolveAppEnvironment("test", false)).toBeNull();
  });
});
