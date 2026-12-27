// F-T-052-873: a report that is already STORED keeps its copy, and staff can read it, after the chat has been erased.
// Green on the product as it is; must be red with fault n2.
import { expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { reportScreen } from "../../projects/yaarian/services/backend/src/staff/screens.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it("a report stored before the erasing keeps its text", async () => {
  const suite = await isolatedDatabase();
  const { pool, config, redisPrefix } = suite;
  const app = buildApp({ config, pool, redisPrefix, media: idleMedia });
  const { send, person, askFriend, block } = callPeople(app, pool);
  try {
    const l = await person();
    const d = await person();
    const { id: requestId } = await askFriend(l, d);
    const answer = await send("POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" });
    const { friendship: { id } } = answer.json<{ friendship: { id: string } }>();
    const say = (by: typeof d, text: string) => send("POST", `/v1/friendships/${id}/messages`, by, { friendshipId: id, text });
    expect((await say(l, "hello")).statusCode).toBe(201);
    const sent = await say(d, "the reported sentence");
    expect(sent.statusCode).toBe(201);
    const messageId = sent.json<{ id: string }>().id;
    expect((await block(l, d)).statusCode).toBe(204);
    const report = await send("POST", "/v1/reports", l, { targetAccountId: d.accountId, messageId, category: "other", context: "chat" });
    expect(report.statusCode).toBe(204);
    const stored = async () => (await pool.query("SELECT id, evidence_text, evidence_sent_at::text AS at FROM reports")).rows;
    const before = await stored();
    expect(before).toMatchObject([{ evidence_text: "the reported sentence", at: expect.any(String) }]);

    await pool.query(`UPDATE friendships SET since = since - interval '49 hours', warmed_up_at = warmed_up_at - interval '49 hours',
      removed_at = removed_at - interval '49 hours' WHERE id = $1`, [id]);
    await createEraseLoop({ pool, mode: "chats", warn: () => undefined }).tick();
    // The chat really is gone, so the copy is the only text left.
    expect((await pool.query(`SELECT chat_erased_at IS NOT NULL AS erased,
      (SELECT count(*)::int FROM messages) AS messages FROM friendships WHERE id = $1`, [id])).rows).toEqual([{ erased: true, messages: 0 }]);
    expect(await stored()).toEqual(before);
    const shown = await readReport(pool, { staff: "s7" }, before[0].id);
    expect(shown.answer).toBe("shown");
    if (shown.answer === "shown") expect(reportScreen(shown.view, 100).join("\n")).toContain("the reported sentence");
  } finally {
    try { await app.close(); } finally { await suite.close(); }
  }
});
