// Opus review of T-052 S7. Uses the author's own world and model, unchanged. `it`, `expect`, `describe` are vitest globals.
// Each case is a state that the model run with its fixed seed never reaches (probe0.txt).
import { world } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-world.js";

async function story(what: (w: Awaited<ReturnType<typeof world>>) => Promise<void>) {
  const w = await world(0);
  try { await what(w); } finally { await w.close(); }
}
const one = async (w: any, sql: string, values: unknown[]) => (await w.eyes.query(sql, values)).rows[0];

describe("S7 gaps", () => {
  // FALSE RED?: exactly 48 h of the moved clock after an end, as integer steps of the random run can make it.
  it("G1 an end exactly 48 hours ago", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.friends(A, B);
    await w.block(A, B);
    await w.advance(w.m.v + 23); await w.advance(w.m.v + 23); await w.advance(w.m.v + 2);
  }), 120_000);

  // FALSE RED?: design section 5.1, the profile step "sets `used`": somebody with a saved profile and no request.
  it("G2 a saved profile and no request: the profile step raises used", () => story(async (w) => {
    const [A] = w.everyone as any[];
    await w.send("PUT", "/v1/me/profile", A, { interests: ["chess"], languages: ["en"], bio: "I like chess" });
    await w.remove(A);
    await w.runOut();
    expect(await one(w, "SELECT used, bio, interests, erased_at IS NOT NULL AS done FROM accounts WHERE id = $1", [A.accountId]))
      .toEqual({ used: "reached", bio: "", interests: [], done: true });
  }), 120_000);

  // Section 6: the content of the profile is emptied. With a request, so that `used` is raised before the profile step.
  it("G3 a full profile is emptied", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.send("PUT", "/v1/me/profile", A, { interests: ["chess"], languages: ["en"], bio: "I like chess" });
    await w.eyes.query(`UPDATE accounts SET quiet_hours = '{"startUtcMinute":60,"endUtcMinute":120}' WHERE id = $1`, [A.accountId]);
    await w.request(A, B, "decline");
    await w.remove(A);
    await w.runOut();
    expect(await one(w, "SELECT bio, interests, languages, quiet_hours FROM accounts WHERE id = $1", [A.accountId]))
      .toEqual({ bio: "", interests: [], languages: [], quiet_hours: null });
  }), 120_000);

  // Section 6: `opener_*` emptied with the messages, for a pair of two living people too.
  it("G4 an accepted question opens the chat, and the opener goes with it", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    const reply = await w.send("POST", "/v1/friend-requests", A, { to: B.accountId, introPromptId: "ask_song" });
    expect(reply.statusCode, reply.body).toBe(201);
    const { id } = reply.json() as { id: string };
    w.m.requests.set(id, w.m.v);
    const done = await w.send("POST", `/v1/friend-requests/${id}/actions`, B, { requestId: id, action: "accept" });
    const f = (done.json() as any).friendship.id;
    w.m.pairs.set(f, { a: A.accountId, b: B.accountId });
    expect((await one(w, "SELECT opener_asked_by AS x FROM friendships WHERE id = $1", [f])).x).toBe(A.accountId);
    await w.block(A, B);
    await w.advance(w.m.v + 73);
    expect((await one(w, "SELECT opener_asked_by AS x FROM friendships WHERE id = $1", [f])).x).toBe(null);
  }), 120_000);

  // Section 2: "A suspension or ban alone erases nothing."
  it("G5 suspended for 80 hours with an open chat", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.friends(A, B);
    expect(await w.suspended(A)).toBe("done");
    await w.advance(w.m.v + 80);
    expect((await one(w, "SELECT count(*)::int AS n FROM messages", [])).n).toBe(10);
  }), 120_000);

  // The same sentence, for the profile: 29 days of a bar and nobody deletes.
  it("G8 suspended for 29 days, never deleted", () => story(async (w) => {
    const [A] = w.everyone as any[];
    expect(await w.suspended(A)).toBe("done");
    await w.advance(w.m.v + 696);
    expect((await one(w, "SELECT profile_erased_at AS x FROM accounts WHERE id = $1", [A.accountId])).x).toBe(null);
  }), 120_000);

  // Section 2 and 5: "D deletes while suspended or banned: asked_at; the row is not closed then". It stays barred.
  it("G6 deletes while suspended and stays suspended", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.friends(A, B);
    expect(await w.suspended(A)).toBe("done");
    await w.remove(A);
    await w.runOut();
    expect(await one(w, "SELECT status, status_reason, install_hash IS NOT NULL AS phone, erased_at IS NOT NULL AS done FROM accounts WHERE id = $1",
      [A.accountId])).toEqual({ status: "suspended", status_reason: "rules", phone: true, done: true });
  }), 120_000);

  // Section 5: a room that settles late: the call goes then, and the account is finished.
  it("G7 a held room settles after day 30", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    const f = await w.friends(A, B);
    const id = (await w.call(f, A, B, "stuck"))!;
    await w.remove(A);
    await w.advance(w.m.v + 721);
    expect((await one(w, "SELECT erased_at FROM accounts WHERE id = $1", [A.accountId])).erased_at).toBe(null);
    await w.eyes.query("DELETE FROM room_cleanup WHERE call_id = $1", [id]);
    await w.eyes.query("DELETE FROM room_provisioning WHERE call_id = $1", [id]);
    w.m.calls.get(id)!.held = false;
    await w.round();
    expect((await one(w, "SELECT erased_at IS NOT NULL AS done FROM accounts WHERE id = $1", [A.accountId])).done).toBe(true);
  }), 120_000);
});
