import { expect, it, vi } from "vitest";
import * as db from "./db.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("create cannot return conflict from two incompatible snapshots", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite);
  const original = db.blocked;
  try {
    const [a,b] = await s.users(2);
    const role = s.role("create");
    const profile = (interests: string[]) => s.send(s.role("setup"), "PUT", "/v1/me/profile", a, {interests,languages:["en"]});
    expect((await profile(["cricket"])).statusCode).toBe(200);
    // Pause just this precheck between the sender read and the friendship read.
    let changed = false;
    vi.spyOn(db,"blocked").mockImplementation(async (client,x,y) => {
      const answer = await original(client,x,y);
      if (client === role.pool && !changed) {
        changed = true;
        expect((await profile([])).statusCode).toBe(200);
        await s.befriend(b!,a!);
      }
      return answer;
    });
    const response = await s.send(role,"POST","/v1/friend-requests",a,{
      to:b!.accountId,introPromptId:"shared_interest",introInterest:"cricket",
    });
    // Before profile update: 201. From then on invalid intro takes priority over friendship: 400.
    expect([201,400]).toContain(response.statusCode);
  } finally {
    vi.restoreAllMocks();
    await s.finish();
    await suite.close();
  }
}, 15000);
