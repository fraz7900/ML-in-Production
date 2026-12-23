/** PR #200 round 3 (Opus), F-T-033-261: pass on 689ddc11; each fails when the named guard is removed. */
import type { RegisterResponse } from "@yaarian/shared";

import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

it("G1 a restore that FAILS after sign-out started does not show the storage error (epoch check in catch)", async () => {
  const h = app({ seed: sessionOf("A") });
  const read = deferred<never>();
  h.store.load = () => read.promise;
  const restoring = h.auth.load();
  const erase = deferred();
  h.storage.gates.set(`delete ${KEY}`, erase.promise);
  const out = h.auth.signOut();
  read.reject(new Error("keystore"));
  await restoring;
  expect(h.auth.getView().state.kind).toBe("signingOut");
  erase.resolve();
  await out;
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

it("G2 a sign-in that completes while a restore is reading stays signed in and saved (epoch bump in register)", async () => {
  const h = app({ seed: sessionOf("A") });
  const read = deferred();
  h.storage.gates.set(`get ${KEY}`, read.promise);
  const restoring = h.auth.load();
  await flush();
  await h.auth.register(REGISTER_FORM);
  expect(h.auth.token()).toBe(sessionOf("B").sessionToken);
  read.resolve();
  await restoring;
  await h.auth.settled();
  expect(h.auth.token()).toBe(sessionOf("B").sessionToken);
  expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(sessionOf("B"));
});

it("G3 (F-T-033-262, FAILS, pre-existing) two sign-ins sent at once: the second reply arrives during sign-out", async () => {
  const replies = [deferred<RegisterResponse>(), deferred<RegisterResponse>()];
  let n = 0;
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), () => replies[n++]!.promise);
  await auth.load();
  void auth.register(REGISTER_FORM);
  void auth.register(REGISTER_FORM); // before the button is redrawn as disabled
  await flush();
  replies[0]!.resolve({ ...sessionOf("B"), ageAssurance: "declared" } as never);
  await flush();
  const erase = deferred();
  storage.gates.set(`delete ${KEY}`, erase.promise);
  const out = auth.signOut();
  await flush();
  replies[1]!.resolve({ ...sessionOf("C"), ageAssurance: "declared" } as never);
  await flush();
  erase.resolve();
  await out;
  await auth.settled();
  const disk = storage.data.has(KEY) ? "stored" : "not stored";
  expect([auth.getView().state.kind, disk]).not.toEqual(["signedOut", "stored"]);
});
