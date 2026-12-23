/** Review probes, T-039 S4.1 (F-T-039-1062, 1063). A test that is RED shows the fault. */
import { pairPhones, type PairingApi } from "../../projects/yaarian/apps/mobile/dev/pairing";
import { resolveBackendOrigins } from "../../projects/yaarian/apps/mobile/src/config";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));

/** React Native on Android sets no time limit on a request (OkHttpClientProvider.kt: connect, read and write 0). */
test("1062: one reply that never comes (the server is fine) costs a round, not the whole step", async () => {
  let first = true;
  const api = {
    getCatalog: () => {
      if (!first) return Promise.resolve({ interests: ["chess"], languages: ["ur"] });
      first = false;
      return new Promise(() => undefined);
    },
    saveMyProfile: async () => ({}),
    listFriends: async () => ({ items: [] }),
    listFriendRequests: async () => ({ items: [] }),
    discover: async () => ({ items: [], nextCursor: null }),
  } as unknown as PairingApi;
  // pollMs : stepLimitMs = 1 : 100, as 3 s and 5 minutes in the app.
  const result = await pairPhones({ api, me: "acct_AAAAAAAAAAAAAAAAAAAAAA" as never, requestMicrophone: async () => "granted", pollMs: 5, stepLimitMs: 500 });
  expect(result).toMatchObject({ step: "search" });
});

test("1063 (reading): a development build takes any https server, so an address left in the shell decides who is befriended", () => {
  expect(resolveBackendOrigins("https://staging.example.com", "development")).toMatchObject({ ok: true, http: "https://staging.example.com" });
});
