// Review only, S2a3: an older question that fails after the newer one was answered takes nothing back.
import { deferred, flush, jsonResponse, suspendedUntil, world } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

it("the newer answer stands, without 'We can't load the details'", async () => {
  const w = await world();
  await w.refused();
  await flush();
  const older = deferred<Response>();
  const newer = deferred<Response>();
  const queue = [older, newer];
  w.server.status = () => queue.shift()!.promise;
  const both = [w.auth.checkAccount(), w.auth.checkAccount()];
  newer.resolve(jsonResponse(suspendedUntil(null, "rules")));
  await flush();
  older.resolve(jsonResponse({ error: "internal" }, 503));
  await Promise.all(both);
  expect(w.auth.getView().barred).toEqual({ status: suspendedUntil(null, "rules"), unanswered: false });
});
