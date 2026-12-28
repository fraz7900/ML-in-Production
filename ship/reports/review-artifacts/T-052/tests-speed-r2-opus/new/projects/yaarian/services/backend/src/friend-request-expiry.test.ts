// T-029 S1: H-148 (docs/lock-coupling-design.md, section 3 "Lists and reads" and section 4). GET /v1/friend-requests
// projects `expired` on read and writes nothing, so a pending request that a party holds locked never delays the list.
// Only the maintenance sweep writes the expiry, and it skips locked rows (SKIP LOCKED) instead of waiting for them.
import { FriendRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { change, Delivery } from "./delivery.js";
import { expireRequests } from "./friends.js";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const LIST_DEADLINE_MS = 1_500;

describe.skipIf(skipDbTests)("T-029 S1 expiry projection (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function staleRequest() {
    const [f, v] = await s.users(2);
    const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", f, { to: v!.accountId, introPromptId: "new_here" });
    const { id } = FriendRequest.parse(sent.json());
    await suite.pool.query("UPDATE friend_requests SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [id]);
    return { f: f!, v: v!, id };
  }
  const storedStatus = async (id: string) =>
    (await suite.pool.query<{ status: string }>("SELECT status FROM friend_requests WHERE id = $1", [id])).rows[0]!.status;
  const sweep = () => change(suite.pool, (db, deliver) => expireRequests(db, deliver, new Delivery(undefined)));

  it("[H-148] a held stale pending row does not delay the list, which shows it as expired and writes nothing", async () => {
    const { v, id } = await staleRequest();
    await s.hold(s.role("holder"), [["SELECT 1 FROM friend_requests WHERE id = $1 FOR UPDATE", [id]]]);
    const viewer = s.role("viewer");
    const reply = await Promise.race([
      s.send(viewer, "GET", "/v1/friend-requests", v),
      new Promise<"waited">((resolve) => setTimeout(() => resolve("waited"), LIST_DEADLINE_MS)),
    ]);
    expect(reply).not.toBe("waited");
    if (reply === "waited") return;
    expect(reply.statusCode).toBe(200);
    expect(reply.json<{ items: Array<{ id: string; status: string }> }>().items).toMatchObject([{ id, status: "expired" }]);
    expect(await storedStatus(id)).toBe("pending");
  });

  it("[H-148] the maintenance sweep skips a held row, and expires it once the row is free", async () => {
    const { id } = await staleRequest();
    const held = await s.hold(s.role("holder"), [["SELECT 1 FROM friend_requests WHERE id = $1 FOR UPDATE", [id]]]);
    const skipped = await Promise.race([sweep().then(() => "returned"), new Promise<"waited">((resolve) => setTimeout(() => resolve("waited"), LIST_DEADLINE_MS))]);
    expect(skipped).toBe("returned");
    expect(await storedStatus(id)).toBe("pending");
    await held.release();
    await sweep();
    expect(await storedStatus(id)).toBe("expired");
  });
});
