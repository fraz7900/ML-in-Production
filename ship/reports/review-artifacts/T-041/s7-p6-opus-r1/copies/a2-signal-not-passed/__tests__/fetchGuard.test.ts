/**
 * @jest-environment node
 */
import { CredentialEgressRefused, installFetchGuard, type FetchGuard } from "../src/calls/fetchGuard";

const JWT = ["synthetic", "room", "credential", "A1b2C3d4"].join(".");
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const SESSION = "yr1_" + "S".repeat(43);

interface Harness {
  target: { fetch: typeof fetch };
  calls: unknown[][];
  guard: FetchGuard;
  original: typeof fetch;
}

function setup(): Harness {
  const calls: unknown[][] = [];
  const original = (async (...args: unknown[]) => {
    calls.push(args);
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const target = { fetch: original };
  const guard = installFetchGuard({ target, now: () => NOW });
  guard.protect(JWT, NOW + 60_000);
  return { target, calls, guard, original };
}

async function refused(h: Harness, input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<void> {
  await expect(h.target.fetch(input, init)).rejects.toBeInstanceOf(CredentialEgressRefused);
  expect(h.calls).toHaveLength(0);
}

describe("credential egress guard (D-113)", () => {
  describe("refuses HTTP(S) validation and the room-token query parameter before native fetch", () => {
    test.each([
      ["https string", "https://rtc.example.test/rtc/v1/validate?access_token=abc"],
      ["http string", "http://rtc.example.test/rtc/v1/validate?access_token=abc"],
      ["legacy validate path", "https://rtc.example.test/rtc/validate"],
      ["validate path with trailing slash", "https://rtc.example.test/rtc/v1/validate/"],
      ["upper-case scheme and path", "HTTPS://RTC.EXAMPLE.TEST/RTC/V1/VALIDATE"],
      ["any path with access_token", "https://rtc.example.test/anything?access_token=abc"],
      ["upper-case parameter name", "https://rtc.example.test/anything?ACCESS_TOKEN=abc"],
      ["parameter after others", "https://rtc.example.test/a?x=1&y=2&access_token="],
      ["region discovery path", "https://rtc.example.test/settings/regions"],
      ["region discovery trailing slash", "https://rtc.example.test/settings/regions/"],
    ])("%s", async (_name, url) => {
      const h = setup();
      await refused(h, url);
    });

    test("normalizes URL and Request inputs", async () => {
      const h = setup();
      await refused(h, new URL("https://rtc.example.test/rtc/v1/validate?access_token=abc"));
      await refused(h, new Request("https://rtc.example.test/anything?access_token=abc"));
      await refused(h, new Request("https://rtc.example.test/settings/regions"));
    });

    test("refuses a Request whose URL is overridden by nothing: init does not launder the URL", async () => {
      const h = setup();
      await refused(h, new Request("https://rtc.example.test/rtc/validate"), { method: "GET", headers: { accept: "application/json" } });
    });

    test("a malformed or relative string that still names the parameter is refused", async () => {
      const h = setup();
      await refused(h, "/rtc/v1/validate?access_token=abc");
      await refused(h, "not a url ?access_token=abc");
    });
  });

  describe("an unparseable URL is judged as network egress, never waved through", () => {
    test.each([
      ["names the token parameter", "http://[bad/x?access_token=abc"],
      ["is an SDK credential path", "https://[bad/rtc/v1/validate"],
      ["is a region lookup path", "https://[bad/settings/regions?x=1"],
    ])("one that %s", async (_name, url) => {
      const h = setup();
      await refused(h, url);
    });

    test("one that contains a protected token", async () => {
      const h = setup();
      await refused(h, `http://[bad/x?t=${JWT}`);
    });
  });

  describe("matches a protected token however the URL spells it", () => {
    test("percent-encoded in the URL while the token itself has reserved characters", async () => {
      const h = setup();
      h.guard.protect("tok/en+1=", NOW + 60_000);
      await refused(h, "https://app.example.test/x?t=tok%2Fen%2B1%3D");
    });

    test("verbatim in the URL when decoding would change it", async () => {
      const h = setup();
      h.guard.protect("tok%41x", NOW + 60_000);
      await refused(h, "https://app.example.test/x?t=tok%41x");
    });
  });

  describe("refuses the protected room JWT in any HTTP(S) position", () => {
    test.each([
      ["a path segment", `https://app.example.test/x/${JWT}`],
      ["another query parameter", `https://app.example.test/x?t=${JWT}`],
      ["an encoded query parameter", `https://app.example.test/x?t=${encodeURIComponent(JWT)}`],
      ["the fragment", `https://app.example.test/x#${JWT}`],
    ])("in %s", async (_name, url) => {
      const h = setup();
      await refused(h, url);
    });

    test.each([
      ["a plain object", { authorization: `Bearer ${JWT}` }],
      ["an upper-case name", { Authorization: `Bearer ${JWT}` }],
      ["a Headers instance", new Headers({ authorization: `Bearer ${JWT}` })],
      ["a tuple array", [["Authorization", `Bearer ${JWT}`]] as [string, string][]],
      ["another header", { "x-forward": JWT }],
    ])("in the headers of init as %s", async (_name, headers) => {
      const h = setup();
      await refused(h, "https://app.example.test/api", { headers });
    });

    test("in the headers of a Request input", async () => {
      const h = setup();
      await refused(h, new Request("https://app.example.test/api", { headers: { authorization: `Bearer ${JWT}` } }));
    });

    test("refusal is a fixed code that carries no URL, header or token", async () => {
      const h = setup();
      const error = await h.target.fetch(`https://app.example.test/x?t=${JWT}`).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CredentialEgressRefused);
      expect((error as Error).message).toBe("credential_egress_refused");
      expect(JSON.stringify(error)).not.toContain(JWT);
      expect(String((error as Error).stack)).not.toContain(JWT);
    });

    test("a token is protected until its expiry plus the grace window, then forgotten", async () => {
      const calls: unknown[][] = [];
      const target = { fetch: (async (...args: unknown[]) => (calls.push(args), new Response("{}"))) as typeof fetch };
      let now = NOW;
      const guard = installFetchGuard({ target, now: () => now });
      guard.protect(JWT, NOW + 1000);
      now = NOW + 1000;
      await expect(target.fetch(`https://app.example.test/x?t=${JWT}`)).rejects.toBeInstanceOf(CredentialEgressRefused);
      now = NOW + 24 * 60 * 60 * 1000;
      guard.protect("other-" + JWT, now + 1000);
      await target.fetch(`https://app.example.test/x?t=${JWT}`);
      expect(calls).toHaveLength(1);
    });
  });

  describe("passes everything unrelated to the room credential", () => {
    test("an authenticated app REST request with the session token in the Authorization header", async () => {
      const h = setup();
      await h.target.fetch("https://api.example.test/v1/calls/call_x", { method: "POST", headers: { authorization: `Bearer ${SESSION}`, "Call-View": "2" } });
      expect(h.calls).toHaveLength(1);
      expect(h.calls[0]?.[0]).toBe("https://api.example.test/v1/calls/call_x");
    });

    test("a Request and a URL input without credentials", async () => {
      const h = setup();
      await h.target.fetch(new Request("https://api.example.test/v1/friends"));
      await h.target.fetch(new URL("https://api.example.test/v1/me"));
      expect(h.calls).toHaveLength(2);
    });

    test("an access-token-like word elsewhere in a path is not the parameter", async () => {
      const h = setup();
      await h.target.fetch("https://api.example.test/docs/access_token_help");
      expect(h.calls).toHaveLength(1);
    });

    test("non-HTTP schemes are not network egress for the SDK fallback and pass", async () => {
      const h = setup();
      await h.target.fetch("data:text/plain;base64,AAAA");
      expect(h.calls).toHaveLength(1);
    });

    test("passes the original arguments through unchanged", async () => {
      const h = setup();
      const init = { method: "GET" };
      await h.target.fetch("https://api.example.test/v1/me", init);
      expect(h.calls[0]?.[1]).toBe(init);
    });
  });

  describe("installation", () => {
    test("is idempotent: a second install keeps one wrapper and the same guard", () => {
      const h = setup();
      const wrapped = h.target.fetch;
      const again = installFetchGuard({ target: h.target, now: () => NOW });
      expect(again).toBe(h.guard);
      expect(h.target.fetch).toBe(wrapped);
      expect(wrapped).not.toBe(h.original);
    });

    test("isInstalled is true while the wrapper is in place and false once something replaces it", () => {
      const h = setup();
      expect(h.guard.isInstalled()).toBe(true);
      h.target.fetch = h.original;
      expect(h.guard.isInstalled()).toBe(false);
    });

    test("reinstalling over a replaced fetch wraps the new function and keeps protected tokens working", async () => {
      const h = setup();
      const replacement = (async (...args: unknown[]) => (h.calls.push(args), new Response("{}"))) as typeof fetch;
      h.target.fetch = replacement;
      const guard = installFetchGuard({ target: h.target, now: () => NOW });
      guard.protect(JWT, NOW + 60_000);
      expect(guard.isInstalled()).toBe(true);
      await refused(h, `https://app.example.test/x?t=${JWT}`);
    });

    test("there is no way to uninstall it (the guard outlives abort and teardown)", () => {
      const h = setup();
      expect(Object.keys(h.guard).sort()).toEqual(["isInstalled", "protect"]);
    });
  });
});
