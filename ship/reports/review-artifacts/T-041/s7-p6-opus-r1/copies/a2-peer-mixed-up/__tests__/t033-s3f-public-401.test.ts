/**
 * T-033 S3f (F-T-033-562): registration and the first catalog load, which nobody is signed in for, wait at most
 * 10 seconds for the body of a 401 too. Afterwards they fail like a lost connection, and nothing else follows.
 */
import { ApiClient } from "../src/api/client";

const LIMIT_MS = 10_000;

const REGISTRATION = {
  handle: "sam_one",
  declaredAdult: true,
  acceptedTermsVersion: "2026-12-01",
  installId: "0f8fad5b-d9cb-469f-a165-70867728950e",
  clientVersion: "1.0.0",
};

const CALLS = [
  ["registration", (api: ApiClient) => api.register(REGISTRATION)],
  ["the catalog", (api: ApiClient) => api.getCatalog()],
] as const;

const answering = (text: () => Promise<string>) => {
  const fetchImpl = jest.fn(async () => ({ status: 401, ok: false, headers: new Headers(), text }) as unknown as Response);
  const onUnauthorized = jest.fn();
  const onForeignUnauthorized = jest.fn();
  const api = new ApiClient({ baseUrl: "https://api.test", getToken: () => null, fetchImpl, onUnauthorized, onForeignUnauthorized });
  return { api, fetchImpl, onUnauthorized, onForeignUnauthorized };
};

afterEach(() => jest.useRealTimers());

test.each(CALLS)("562 %s: a 401 whose body never ends fails as unreachable after 10 seconds, and asks nothing", async (_name, call) => {
  jest.useFakeTimers();
  const h = answering(() => new Promise<string>(() => undefined));
  const outcome = jest.fn();
  void call(h.api).catch(outcome);
  await jest.advanceTimersByTimeAsync(LIMIT_MS - 1);
  expect(outcome).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ code: "network", status: 0 }));
  expect(h.fetchImpl).toHaveBeenCalledTimes(1);
  expect(h.onUnauthorized).not.toHaveBeenCalled();
  expect(h.onForeignUnauthorized).not.toHaveBeenCalled();
});

test.each(CALLS)("562 %s: a 401 whose body arrives in time is the answer it was before", async (_name, call) => {
  const ours = answering(async () => JSON.stringify({ error: { code: "unauthorized" } }));
  const page = answering(async () => "<html>sign in to this network</html>");
  const before = await call(page.api).catch((error: unknown) => error);
  expect(before).toEqual(expect.objectContaining({ status: 401 }));
  expect(before).not.toEqual(expect.objectContaining({ code: "network" }));
  await expect(call(ours.api)).rejects.toEqual(expect.objectContaining({ status: 401 }));
});
