/** P1: a late 401 of an old sign-in against a newer account, with real React and the real app. */
import { appOwnerFor } from "@app/src/session/appOwner";
import { jsonResponse } from "@support/fixtures";
import { deferred, sessionOf } from "@support/storageFakes";

import { FakeSocket, ordinary, ORIGINS, phone, settle, signedInAs, unauthorized, type Reply } from "./harness";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A").sessionToken;
const B = sessionOf("B").sessionToken;
const registeredB = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);

afterEach(() => void (FakeSocket.all = []));

test("control: the real app signs in, shows its tabs, and signs out", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const s = await p.show();
  expect(s.text()).not.toContain("Welcome");
  expect(FakeSocket.live()).toHaveLength(1);
  expect(p.count("POST", "/v1/session/renew")).toBe(1);
  await s.press("Sign out on this phone").catch(async () => {
    await s.press("Settings");
    await s.press([...s.host.querySelectorAll("button")].map((b) => b.textContent ?? "").find((t) => t.startsWith("Sign out"))!);
  });
  expect(s.text()).toContain("Welcome");
  expect(p.saved()).toBeNull();
});

describe.each([[false], [true]])("rebuilt between: %s", (rebuild) => {
  test.each([["our body", unauthorized], ["a proxy", () => new Response("<html>", { status: 401 })]])(
    "every request of A answers 401 (%s) after B registered: B stays, open and saved",
    async (_name, answer) => {
      const late: { release: () => void }[] = [];
      const reply: Reply = async (sent) => {
        if (sent.path === "/v1/accounts") return registeredB();
        if (sent.method === "DELETE") return new Response(null, { status: 204 });
        if (sent.token === A) {
          const gate = deferred<void>();
          late.push({ release: () => gate.resolve() });
          await gate.promise;
          return answer();
        }
        return ordinary(sent);
      };
      const p = phone(reply, signedInAs("A", 5));
      let s = await p.show();
      const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
      const ownerApi = owner.api.listFriends().catch(() => undefined); // the root client too, with A's token
      const pinned = owner.scopes.current()!.api.getCallSettings().catch(() => undefined);
      await settle();
      expect(late.length).toBeGreaterThanOrEqual(5);
      await s.press("Sign out on this phone");
      expect(s.text()).toContain("Welcome");
      if (rebuild) {
        await s.leave();
        s = await p.show();
      }
      await s.register();
      const scopeB = owner.scopes.current()!;
      late.forEach((l) => l.release());
      await Promise.all([ownerApi, pinned]);
      await settle();
      expect(owner.auth.token()).toBe(B);
      expect(owner.scopes.current()).toBe(scopeB);
      expect(scopeB.state).toBe("open");
      expect(p.saved()).toBe(B);
      expect(s.text()).not.toContain("Welcome");
    },
  );
});

test("a 401 of A while B's save is still queued behind A's erase leaves B alone", async () => {
  const late = deferred<Response>();
  const p = phone(async (sent) => {
    if (sent.path === "/v1/accounts") return registeredB();
    if (sent.path === "/v1/friendships" && sent.token === A) return late.promise;
    return ordinary(sent);
  }, signedInAs("A", 30));
  const s = await p.show();
  const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
  await owner.auth.signOut();
  const gate = deferred<void>();
  p.storage.gates.set("set yaarian.session", gate.promise);
  await settle();
  await s.register();
  expect(owner.auth.getView().saveStatus).toBe("pending");
  late.resolve(unauthorized());
  await settle();
  gate.resolve();
  await settle();
  expect(p.saved()).toBe(B);
  expect(owner.auth.getView()).toMatchObject({ saveStatus: "saved", notice: null });
});
