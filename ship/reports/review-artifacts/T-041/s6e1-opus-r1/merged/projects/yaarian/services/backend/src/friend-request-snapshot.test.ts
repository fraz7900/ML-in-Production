// T-029 S0b fix pass (F-T-029-403): the create precheck reads in one snapshot, on its own connection. Astra's
// friend-request-precheck.test.ts pauses only reads made on the pool, so it no longer reaches the precheck; this is the
// same scenario, paused on whichever connection makes the first block check.
import { expect, it, vi } from "vitest";

import * as db from "./db.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("create precheck never combines a stale profile with a new friendship into 409", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite);
  const original = db.blocked;
  try {
    const [a, b] = await s.users(2);
    const role = s.role("create");
    const profile = (interests: string[]) => s.send(s.role("setup"), "PUT", "/v1/me/profile", a, { interests, languages: ["en"] });
    expect((await profile(["cricket"])).statusCode).toBe(200);
    let changed = false;
    const spy = vi.spyOn(db, "blocked").mockImplementation(async (client, x, y) => {
      const answer = await original(client, x, y);
      if (!changed) {
        changed = true;
        expect((await profile([])).statusCode).toBe(200);
        await s.befriend(b!, a!);
      }
      return answer;
    });
    const response = await s.send(role, "POST", "/v1/friend-requests", a, {
      to: b!.accountId, introPromptId: "shared_interest", introInterest: "cricket",
    });
    expect(spy).toHaveBeenCalled();
    expect(changed).toBe(true);
    // 201 is the state before the edit; the edited profile makes the intro invalid (400), which outranks the friendship.
    expect([201, 400]).toContain(response.statusCode);
  } finally {
    vi.restoreAllMocks();
    await s.finish();
    await suite.close();
  }
}, 15000);
