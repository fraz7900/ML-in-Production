import assert from "node:assert/strict";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { PairLockScenario } from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts";
import { seedProfiles } from "../../projects/yaarian/services/backend/src/seed.ts";
assert.equal(process.env.YAARIAN_TEST_DATABASE, "yaarian_mandarin_a_test");
const db = await isolatedDatabase();
const suite = new PairLockScenario(db);
try {
  const [viewer, speaker, other] = await suite.users(3);
  const role = suite.role("setup");
  await seedProfiles(db.pool);
  for (const [who, code] of [[speaker,"zh"], [other,"bn"]]) {
    const saved = await suite.send(role,"PUT","/v1/me/profile",who,{interests:["music"], languages:[code]});
    assert.equal(saved.statusCode,200);
    const card = await suite.send(role,"GET","/v1/profiles/" + who.accountId,viewer);
    assert.deepEqual(card.json().languages,[code]);
  }
  const browse = (query) => suite.send(role,"GET","/v1/discovery?limit=1&" + query,viewer);
  let cursor = "";
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const page = (await browse("languages=zh" + cursor)).json();
    assert.equal(page.items.length,1);
    const row = page.items[0];
    assert(row.languages.includes("zh"));
    seen.add(row.accountId);
    if (i === 3) assert.equal(page.nextCursor,null);
    else {
      assert(page.nextCursor);
      cursor = "&cursor=" + page.nextCursor;
      assert.equal((await browse("languages=bn" + cursor)).statusCode,400);
    }
  }
  assert.equal(seen.size,4);
  assert(seen.has(speaker.accountId));
  assert(!seen.has(other.accountId));
  const request = await suite.send(role,"POST","/v1/friend-requests",speaker,{to:viewer.accountId,introLanguage:"zh",introPromptId:"same_language"});
  assert.equal(request.json().introLanguage,"zh");
  console.log("Public profiles, four distinct zh pages including three seeds, changed filter refused, bn excluded, friend request passed");
} finally {
  await suite.finish();
  await db.close();
}
