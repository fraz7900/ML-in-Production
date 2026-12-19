/**
 * T-023 slice 2 round-1 review (Opus second reviewer) reproductions. Copy into
 * projects/yaarian/apps/mobile/__tests__/ (fix the import prefix `M` to "..") to commit as tests.
 *
 * R1 (F-T-023-201): pins "a 401 during the drain closes the scope before any further pending entry is sent".
 *     Passes at cdf81b2; FAILS under mutant 401-no-close (sessionScope.ts openScope without `scope?.close()`),
 *     which the PR's own tests (sessionScope.test.ts test 5, A6d during the drain) do not detect.
 * R2 (F-T-023-202): pins "a restored session (load) gets a scope and its sign-out drains the pending disable".
 *     Passes at cdf81b2; FAILS under mutant load-no-open (authController.load without hooks.opened).
 * R3 (F-T-023-203): a rejected account whose cleanup record never became durable is restored after the NEXT
 *     account's durable cleanup (the consult's claim "every ended token that can still be on disk is in the owners").
 *     FAILS at cdf81b2 (restores A).
 */
import type { CallConsentState } from "@yaarian/shared";

import { AuthController } from "../../../../projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "../../../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { ScopeOwner, SIGN_OUT_DRAIN_MS } from "../../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { consentSyncFor } from "../../../../projects/yaarian/apps/mobile/src/viewmodel/consentSync";
import { FRIENDSHIP, INSTALL_ID } from "../../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { REGISTER_FORM, consentFake, manualSchedule, rootOf, routedClient, signedInApp } from "../../../../projects/yaarian/apps/mobile/test-support/scopeHarness";
import { memoryStorage, sessionOf } from "../../../../projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../../../../projects/yaarian/apps/mobile/src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const SESSION_KEY = "yaarian.session";
const CLEANUP_KEY = "yaarian.cleanup";
const NOW = new Date("2026-12-19");
const later = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) await later();
};
const consent = (mine: boolean, mutual = false) => ({ friendshipId: FRIENDSHIP, warmedUp: true, mine, mutual }) as CallConsentState;

describe("T-023 s2 Opus review reproductions", () => {
  it("R1 F-T-023-201 a 401 during the drain sends nothing more, even when a held hint keeps the pending disable from retiring", async () => {
    const timers = manualSchedule();
    const wire = routedClient();
    const t = await signedInApp(wire.client, { schedule: timers.schedule });
    const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
    const loading = sync.load();
    wire.reply(wire.gets()[0]!, consent(false));
    await loading;
    sync.flip(true); // enable in flight
    await later();
    t.scope().bus.publish({ type: "consent.updated", state: consent(true, true) } as never); // a hint while the enable is in flight
    sync.flip(false); // disable pending
    const signingOut = t.app.signOut();
    await t.app.settled();
    wire.unauthorized(wire.puts()[0]!); // the session is dead
    await settle();
    expect(wire.puts()).toHaveLength(1); // nothing more is sent with the dead token (design section 6 step 3, A6d)
    expect(t.scope().state).toBe("closed");
    timers.fire(SIGN_OUT_DRAIN_MS); // unblock the mutant run
    await signingOut;
  });

  it("R2 F-T-023-202 a session restored by load() owns a scope, and its sign-out drains the pending disable", async () => {
    const fake = consentFake();
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(sessionOf("A")) });
    const owner = new ScopeOwner(rootOf(fake.api) as never, () => undefined);
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("unused")), undefined, owner);
    await app.load();
    expect(app.getView().state.kind).toBe("signedIn");
    const scope = owner.current();
    expect(scope).not.toBeNull();
    const sync = consentSyncFor(scope!, FRIENDSHIP)!;
    const loading = sync.load();
    fake.gets[0]!.resolve(consent(false));
    await loading;
    sync.flip(true);
    await later();
    sync.flip(false);
    const signingOut = app.signOut();
    await settle();
    fake.puts[0]!.answer.resolve(consent(true));
    await settle();
    fake.puts[1]?.answer.resolve(consent(false));
    await signingOut;
    expect(fake.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it("R3 F-T-023-203 after B's durable cleanup a restart must not restore rejected A whose own record never landed", async () => {
    const A = sessionOf("A");
    const B = sessionOf("B");
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });
    const realSet = storage.setItem;
    const realDelete = storage.deleteItem;
    let cleanupWrites = 0;
    storage.setItem = async (key, value) => {
      if (key === CLEANUP_KEY && cleanupWrites++ === 0) throw new Error("transient"); // A's record never lands
      if (key === SESSION_KEY) throw new Error("save"); // B's save fails: A stays on disk
      return realSet(key, value);
    };
    storage.deleteItem = async (key) => {
      if (key === SESSION_KEY) throw new Error("transient"); // every session delete fails
      return realDelete(key);
    };
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never);
    await app.load();
    await app.sessionRejected(A.sessionToken); // A is dead on the server; its cleanup fails and leaves no record
    expect(storage.data.has(CLEANUP_KEY)).toBe(false);
    await app.register(REGISTER_FORM);
    await app.settled();
    await app.signOut(); // B's cleanup: its record IS durable now
    expect(storage.data.has(CLEANUP_KEY)).toBe(true);
    // Restart over exactly what is on disk, with a store that works.
    const copy = memoryStorage(Object.fromEntries(storage.data));
    const restored = await new SessionStore(copy, () => INSTALL_ID).load(NOW);
    expect(restored?.accountId ?? null).toBeNull(); // A ended (rejected) and B's durable record should cover the stored A
  });
});
