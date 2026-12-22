import { CallConsentOffer } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startServer } from "./app.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: "v1" | "v2", id: string) => `/${version}/friendships/${id}/call-consent`;
interface Frame { type: string; offer?: CallConsentOffer & { ownVersion: number } }

describe.skipIf(skipDbTests)("PR 164 session wait (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  const sockets: WebSocket[] = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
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
  const put = (role: Role, w: World, who: User, enabled = true) =>
    s.send(role, "PUT", path("v1", w.id), who, { friendshipId: w.id, enabled });
  // A socket on the app of `role`: only events produced by requests sent to that app reach it.
  async function watch(role: Role, who: User, version: 1 | 2 | 3 = 2) {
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

  it("v3 legacy echo reflects an own OFF committed during session wait",async()=>{
    const w=await world(), reader=s.role("reader"), gate=s.role("gate"), writer=s.role("writer");
    const stream=await watch(reader,w.v,3);
    const held=await s.hold(gate,[["SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[w.v.accountId]]]);
    expect((await put(reader,w,w.v)).statusCode).toBe(200);
    await s.waitBlocked(reader,gate);
    const off=s.start(()=>s.send(writer,"PUT","/v3/friendships/"+w.id+"/call-consent",w.v,
      {friendshipId:w.id,enabled:false,writer:crypto.randomUUID(),op:crypto.randomUUID(),writeSeq:1,base:0,era:suite.config.CONSENT_ERA}));
    await s.until("OFF committed",async()=> (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id=$1 AND account_id=$2",[w.id,w.v.accountId])).rowCount===0);
    await held.release();
    expect((await off.promise).statusCode).toBe(200);
    expect(stream.offers().map(({mine,ownVersion})=>({mine,ownVersion}))).toEqual([{mine:false,ownVersion:1}]);
  });
});
