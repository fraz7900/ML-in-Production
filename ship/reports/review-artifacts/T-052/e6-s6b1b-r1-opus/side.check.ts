// The body of last-step.test.ts:42 (F-T-052-1560), 16 times, with the side on which the person stands in each pair.
// @ts-nocheck
import { eraseCallStep } from "@erase/call-step.js";
import { eraseChatStep } from "@erase/chat-step.js";
import { eraseConsentStep } from "@erase/consent-step.js";
import { eraseBarePairStep } from "@erase/last-step.js";
import { lastStepWorld } from "@erase/test-last-step.js";

const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep, call: eraseCallStep });
const { sql, two, friends, erased, pairSteps } = world;

it("says for each side whether the other row is still there", { timeout: 120_000 }, async () => {
  const seen = [];
  for (let i = 0; i < 16; i++) {
    const [d, l] = await two(), m = await world.people.person();
    const asked = await friends(d, l), next = await friends(d, m);
    await erased(d);
    for (const id of [asked, next]) await pairSteps(id);
    const rows = await sql("SELECT id, account_a = $1 AS first FROM friendships WHERE id = ANY($2)", [d.accountId, [asked, next]]);
    const side = [asked, next].map((id) => rows.find((row) => row.id === id)?.first ? "first" : "second").join("/");
    const said = await eraseBarePairStep(world.pool, asked);
    const there = (await sql("SELECT 1 FROM friendships WHERE id = $1", [next])).length === 1;
    seen.push(`${side}:${said}:${there ? "there" : "GONE"}`);
  }
  console.log(`sides\n${seen.join("\n")}`);
  expect(seen.filter((line) => line.endsWith("GONE"))).toEqual([]);
});
