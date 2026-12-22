// T-029 S5b fix pass 1 (PR #164): the two event authorizers of consent/routes.ts and the offers they mint.
//  - F-T-029-2401: with no account lock a recipient's confirm can commit while a dispatch or a GET is between its friendship check and
//    the offer. What it sends must be minted on the generation that confirm left.
import { CallConsentOffer } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startServer } from "./app.js";
import * as friends from "./friends.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: "v1" | "v2", id: string) => `/${version}/friendships/${id}/call-consent`;
function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
interface Frame { type: string; offer?: CallConsentOffer }

describe.skipIf(skipDbTests)("T-029 S5b fix 1: event authorizers (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  const sockets: WebSocket[] = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.close();
    await s.finish();
    vi.restoreAllMocks();
  });

  // V is ON and F is OFF, both warmed up: an ON of F is a mutual rise.
  async function world() {
    const [v, f] = await s.users(2);
    return { id: await s.callEnabled(v!, f!, [v!]), v: v!, f: f! };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const offerFrom = async (role: Role, w: World, who: User) =>
    CallConsentOffer.parse((await s.send(role, "GET", path("v2", w.id), who)).json());
  const put = (role: Role, w: World, who: User, enabled = true) =>
    s.send(role, "PUT", path("v1", w.id), who, { friendshipId: w.id, enabled });
  const confirm = (role: Role, w: World, who: User, receipt: string) =>
    s.send(role, "POST", `${path("v2", w.id)}/confirm`, who, { receipt });

  // A socket on the app of `role`: only events produced by requests sent to that app reach it.
  async function watch(role: Role, who: User, version: 1 | 2 = 2) {
    const port = await startServer(role.app, 0);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [`yaarian.v${version}`, who.sessionToken]);
    sockets.push(socket);
    const frames: Frame[] = [];
    socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data)) as Frame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("WebSocket upgrade failed")), { once: true });
    });
    return { frames, offers: () => frames.flatMap((frame) => frame.type === "consent.updated" && frame.offer ? [frame.offer] : []) };
  }

  // Parks the first friendship check of `who` AFTER its read, inside its transaction.
  function parkAfterCheck(w: World, who: User) {
    const [entered, release] = [latch(), latch()];
    const original = friends.keyedActiveFriendship;
    let used = false;
    vi.spyOn(friends, "keyedActiveFriendship").mockImplementation(async (...args) => {
      const row = await original(...args);
      if (used || args[1] !== w.id || args[2] !== who.accountId) return row;
      used = true;
      entered.resolve();
      await release.promise;
      return row;
    });
    return { entered: entered.promise, release: release.resolve };
  }

  it("2401 a confirm that commits during the mutual rise's authorization is in the delivered receipt", async () => {
    const w = await world();
    const viewer = s.role("viewer");
    const mine = await offerFrom(s.role("setup"), w, w.v);
    const stream = await watch(viewer, w.v);
    const gate = parkAfterCheck(w, w.v);
    expect((await put(viewer, w, w.f)).statusCode).toBe(200);
    await gate.entered;
    try {
      expect((await confirm(s.role("confirming"), w, w.v, mine.receipt)).statusCode).toBe(200);
    } finally { gate.release(); }
    await s.until("the mutual offer", async () => stream.offers().some((offer) => offer.mutual));
    const delivered = stream.offers().find((offer) => offer.mutual)!;
    expect((await confirm(s.role("after"), w, w.v, delivered.receipt)).statusCode).toBe(200);
  });

  it("2401 a confirm that commits between a GET v2's friendship check and its read is in the returned receipt", async () => {
    const w = await world();
    const mine = await offerFrom(s.role("setup"), w, w.v);
    const gate = parkAfterCheck(w, w.v);
    const viewer = s.role("viewer");
    const reading = s.start(() => offerFrom(viewer, w, w.v));
    await gate.entered;
    try {
      expect((await confirm(s.role("confirming"), w, w.v, mine.receipt)).statusCode).toBe(200);
    } finally { gate.release(); }
    const returned = await reading.promise;
    expect((await confirm(s.role("after"), w, w.v, returned.receipt)).statusCode).toBe(200);
  });
});
