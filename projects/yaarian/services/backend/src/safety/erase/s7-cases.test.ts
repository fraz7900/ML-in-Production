// T-052 S7: fixed stories for states that the seeded run of s7-model.test.ts does not reach (round 1 of review). The
// model watches every commit of each, as there; what is asserted here is the sentence of the design that the story is for.
import { describe, expect, it } from "vitest";

import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { H } from "./test-s7-model.js";
import { world } from "./test-s7-world.js";

type World = Awaited<ReturnType<typeof world>>;

async function story(what: (w: World) => Promise<void>) {
  const w = await world(0);
  try { await what(w); } finally { await w.close(); }
}
const one = async (w: World, sql: string, who: Person | string) =>
  (await w.eyes.query(sql, [typeof who === "string" ? who : who.accountId])).rows[0];
const SHELL = `SELECT bio, interests, languages, quiet_hours, used, profile_erased_at IS NOT NULL AS profile,
  erased_at IS NOT NULL AS done FROM accounts WHERE id = $1`;
const MESSAGES = "SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1";

describe.skipIf(skipDbTests)("T-052 S7: fixed stories beside the model run", () => {
  // §2: "A suspension or ban alone erases nothing": not the chat after 48 h, not the profile after 28 days.
  it("erases nothing of somebody who is only suspended, for 29 days", () => story(async (w) => {
    const [A, B, E] = w.everyone as [Person, Person, Person];
    const ab = await w.friends(A, B);
    for (const who of [A, E]) expect(await w.suspended(who), w.say()).toBe("done");
    await w.advance(w.m.v + 80);
    expect(await one(w, MESSAGES, ab), w.say()).toEqual({ n: 10 });
    await w.advance(w.m.v + H.accountLate - 80);
    expect([await one(w, MESSAGES, ab), (await one(w, SHELL, E)).profile], w.say()).toEqual([{ n: 10 }, false]);
  }), 60_000);

  // §2, §5 and §6: deleted while suspended is due and stays barred; a full profile is emptied; `used` is set by the
  // profile step (§5.1) for somebody with a saved profile and no request.
  it("finishes a suspended account and empties a full profile", () => story(async (w) => {
    const [A, B, C, D, E] = w.everyone as [Person, Person, Person, Person, Person];
    await w.friends(A, B);
    for (const who of [C, D]) await w.profile(who);
    await w.eyes.query(`UPDATE accounts SET quiet_hours = '{"startUtcMinute":60,"endUtcMinute":120}' WHERE id = $1`,
      [C.accountId]);
    await w.request(C, E, "decline");
    expect(await w.suspended(A), w.say()).toBe("done");
    expect(await one(w, SHELL, C), `${w.say()} there to be emptied`).toMatchObject({ bio: "I like chess",
      interests: ["chess"], languages: ["en"], quiet_hours: { startUtcMinute: 60 } });
    expect((await one(w, SHELL, D)).used, w.say()).toBe("no");
    for (const who of [A, C, D]) await w.remove(who);
    await w.runOut();
    expect(await one(w, `SELECT status, status_reason, install_hash IS NOT NULL AS phone, erased_at IS NOT NULL AS done
      FROM accounts WHERE id = $1`, A), w.say()).toEqual({ status: "suspended", status_reason: "rules", phone: true,
      done: true });
    expect(await one(w, SHELL, C), w.say()).toMatchObject({ bio: "", interests: [], languages: [], quiet_hours: null,
      done: true });
    expect(await one(w, SHELL, D), w.say()).toMatchObject({ used: "reached", done: true });
  }), 60_000);

  // §4.2: the opener goes with the chat, between two living people too. An hour before its time a chat or a request is
  // there; half an hour after it, with the job running, it is gone (so that a job one hour late shows); exactly on the
  // hour both answers are right.
  it("empties the opener with the chat at hour 48 and takes a request at hour 384, not earlier", () => story(async (w) => {
    const [A, B, C] = w.everyone as [Person, Person, Person];
    const ab = await w.friends(A, B, "ask_song");
    const asked = (await w.request(A, C))!.id;
    const made = w.m.v;
    const request = "SELECT count(*)::int AS n FROM friend_requests WHERE id = $1";
    const opener = "SELECT opener_asked_by AS by, chat_erased_at IS NOT NULL AS erased FROM friendships WHERE id = $1";
    expect(await one(w, opener, ab), `${w.say()} there to be emptied`).toEqual({ by: A.accountId, erased: false });
    await w.block(A, B);
    const end = w.m.v;
    await w.advance(end + H.erase - 1);
    expect([await one(w, opener, ab), await one(w, MESSAGES, ab)], `${w.say()} gone too early`)
      .toEqual([{ by: A.accountId, erased: false }, { n: 10 }]);
    await w.advance(end + H.erase);
    await w.advance(end + H.erase + 0.5);
    expect([await one(w, opener, ab), await one(w, MESSAGES, ab)], `${w.say()} still there`)
      .toEqual([{ by: null, erased: true }, { n: 0 }]);
    await w.advance(made + H.request - 1);
    expect(await one(w, request, asked), `${w.say()} gone too early`).toEqual({ n: 1 });
    await w.advance(made + H.request + 0.5);
    expect(await one(w, request, asked), `${w.say()} still there`).toEqual({ n: 0 });
  }), 60_000);

  // §5: a room that settles after day 30: the call goes then, the bare row follows, and the account is finished.
  it("finishes an account when its held room settles after day 30", () => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    const ab = await w.friends(A, B);
    const id = (await w.call(ab, A, B, "stuck"))!;
    await w.remove(A);
    await w.advance(w.m.v + H.day30 + 1);
    expect((await one(w, SHELL, A)).done, w.say()).toBe(false);
    await w.settle(id);
    await w.advance(w.m.v + 1);
    expect((await one(w, SHELL, A)).done, w.say()).toBe(true);
    const left = await w.round();
    expect([left.get("calls")!.has(id), left.get("friendships")!.has(ab)], w.say()).toEqual([false, false]);
  }), 60_000);
});
