/** @jest-environment node */
import { installFetchGuard } from "../src/calls/fetchGuard";
import { connectRoom } from "../src/calls/liveKitSignaling";

test("713 A registered credential in a string POST body should be refused", async () => {
  const sink = jest.fn(async () => new Response());
  const target = { fetch: sink as typeof fetch };
  const token = ["synthetic", "room", "credential"].join(".");
  installFetchGuard({ target }).protect(token, Date.now() + 1000);
  await target.fetch("https://example.invalid/", { method: "POST", body: token }).catch(() => undefined);
  expect(sink.mock.calls.length).toBe(0);
});

test("715 A path is not a plain signaling origin", async () => {
  const connect = jest.fn(async () => undefined);
  await connectRoom({
    room: { connect }, serverUrl: "wss://example.invalid/path", environment: "production", token: "synthetic",
    expiresAtMs: Date.now() + 30000, signal: new AbortController().signal,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined }, now: Date.now,
  }).catch(() => undefined);
  expect(connect.mock.calls.length).toBe(0);
});
