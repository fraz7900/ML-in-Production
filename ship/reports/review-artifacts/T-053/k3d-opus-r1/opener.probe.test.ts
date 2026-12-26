// T-055 b1, the question on top of a friendship: every prompt, both people, requests that cross, accepted twice, blocked and
// friends again, what is changed later, and every place that gives a friendship.
import { INTRO_PROMPTS } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.sql("DELETE FROM blocks"); });

const card = (by: Person, interests = ["music"], languages = ["en", "ur"]) => k.people.send("PUT", "/v1/me/profile", by, { interests, languages });
async function two() {
  const both = [await k.people.person(), await k.people.person()] as const;
  for (const one of both) expect((await card(one)).statusCode).toBe(200);
  return both;
}
const PROMPTS = Object.entries(INTRO_PROMPTS as Record<string, { kind: string; text?: string; placeholder?: string | null }>);
const extra = (id: string) => {
  const text = JSON.stringify(INTRO_PROMPTS[id as keyof typeof INTRO_PROMPTS]);
  return { ...text.includes("{language}") || text.includes("\"language\"") ? { introLanguage: "ur" } : {},
    ...text.includes("{interest}") || text.includes("\"interest\"") ? { introInterest: "music" } : {} };
};
const ask = (by: Person, other: Person, introPromptId: string) => k.people.send("POST", "/v1/friend-requests", by,
  { to: other.accountId, introPromptId, ...extra(introPromptId) });
const act = (by: Person, requestId: string, action: string) => k.people.send("POST", `/v1/friend-requests/${requestId}/actions`, by, { requestId, action });
const ships = async (by: Person) => (await k.people.send("GET", "/v1/friendships", by)).json().items as { friend: string; opener?: unknown }[];

it("every prompt: a question opens for both, a hello for nobody, with its placeholder", async () => {
  const table: unknown[] = [];
  for (const [id, { kind }] of PROMPTS) {
    const [a, b] = await two();
    const request = await ask(a, b, id);
    if (request.statusCode >= 300) { table.push([id, kind, "request", request.statusCode, request.body]); continue; }
    expect((await act(b, request.json().id, "accept")).statusCode).toBe(200);
    const [mine, theirs] = [(await ships(a))[0]!.opener, (await ships(b))[0]!.opener];
    table.push([id, kind, mine ?? null]);
    expect.soft(mine).toEqual(theirs);
    expect.soft(mine).toEqual(kind === "question" ? { askedBy: a.accountId, introPromptId: id, ...extra(id) } : undefined);
  }
  say("PROMPTS", table);
  expect(PROMPTS.length).toBeGreaterThan(5);
});

it("requests that cross, one after the other and at once", async () => {
  const results: unknown[] = [];
  for (let round = 0; round < 10; round++) {
    const [a, b] = await two();
    const [one, other] = round % 2 ? await Promise.all([ask(a, b, "ask_song"), ask(b, a, "new_here")])
      : [await ask(a, b, "ask_song"), await ask(b, a, "new_here")];
    const open = await k.sql("SELECT id, sender, recipient, intro_prompt_id, status FROM friend_requests WHERE sender = ANY($1)", [[a.accountId, b.accountId]]);
    // Everybody accepts whatever is there, both at once.
    const accepted = await Promise.all(open.flatMap((row) => [act(a, row.id, "accept"), act(b, row.id, "accept")]));
    const rows = await k.sql("SELECT opener_asked_by, opener_prompt_id FROM friendships WHERE $1 IN (account_a, account_b) AND removed_at IS NULL", [a.accountId]);
    const won = open.find((row) => row.intro_prompt_id === "ask_song");
    results.push([one.statusCode, other.statusCode, open.length, accepted.map((reply) => reply.statusCode).join(), rows.length, rows[0]?.opener_prompt_id ?? null]);
    expect.soft(rows).toHaveLength(1);
    expect.soft(rows[0]).toEqual(won ? { opener_asked_by: a.accountId, opener_prompt_id: "ask_song" } : { opener_asked_by: null, opener_prompt_id: null });
  }
  say("CROSSED", results);
});

it("accepted twice at once, by two phones", async () => {
  for (let round = 0; round < 8; round++) {
    const [a, b] = await two();
    const { id } = (await ask(a, b, "ask_song")).json();
    const replies = await Promise.all([1, 2, 3].map(() => act(b, id, "accept")));
    const rows = await k.sql("SELECT opener_prompt_id FROM friendships WHERE $1 IN (account_a, account_b)", [a.accountId]);
    expect(replies.map((one) => one.statusCode).sort()).toEqual([200, 409, 409]);
    expect(rows).toEqual([{ opener_prompt_id: "ask_song" }]);
  }
});

it("declined, cancelled, and asked again with a hello; friends, blocked, friends again the other way round", async () => {
  const [a, b] = await two();
  await act(b, (await ask(a, b, "ask_song")).json().id, "decline");
  await k.sql("UPDATE friend_requests SET created_at = created_at - interval '60 days', expires_at = expires_at - interval '60 days'").catch(() => undefined);
  const second = await ask(a, b, "ask_song");
  if (second.statusCode < 300) await act(a, second.json().id, "cancel");
  const third = await ask(b, a, "new_here");
  await act(a, third.json().id, "accept");
  const afterHello = [await ships(a), await ships(b)].map((list) => list[0]?.opener ?? null);
  await k.people.block(a, b);
  await k.sql("DELETE FROM blocks");
  const fourth = await ask(b, a, "ask_song");
  await act(a, fourth.json().id, "accept");
  const last = [await ships(a), await ships(b)].map((list) => [list.length, list[0]?.opener ?? null]);
  say("AGAIN", { codes: [second.statusCode, third.statusCode, fourth.statusCode], afterHello, last });
  expect(afterHello).toEqual([null, null]);
  expect(last).toEqual([[1, { askedBy: b.accountId, introPromptId: "ask_song" }], [1, { askedBy: b.accountId, introPromptId: "ask_song" }]]);
});

it("what is changed later: the asker's profile, a suspension and a lift, a prompt nobody knows, an unknown language", async () => {
  const [a, b] = await two();
  const withPlace = PROMPTS.find(([id, { kind }]) => kind === "question" && Object.keys(extra(id)).length > 0)?.[0] ?? "ask_song";
  await act(b, (await ask(a, b, withPlace)).json().id, "accept");
  const was = (await ships(b))[0]!.opener;
  await card(a, ["chess"], ["en"]);
  expect((await ships(b))[0]!.opener).toEqual(was);
  await suspend(k.services, "s1", a.accountId, RULES);
  const hidden = await ships(b);
  await lift(k.services, "s1", a.accountId);
  expect((await ships(b))[0]!.opener).toEqual(was);
  await k.sql("UPDATE friendships SET opener_prompt_id = 'ask_nobody_knows' WHERE $1 IN (account_a, account_b)", [a.accountId]);
  const unknown = await k.people.send("GET", "/v1/friendships", b);
  say("LATER", { prompt: withPlace, was, hidden, unknown: [unknown.statusCode, unknown.body] });
  expect(unknown.statusCode).toBe(200);
  expect(unknown.json().items[0]).not.toHaveProperty("opener");
});

it("no message, no warm-up; nothing of it in a request, a call, a reply to an act or an event", async () => {
  const [a, b] = await two();
  const id = (await ask(a, b, "ask_song")).json().id as string;
  const reply = await act(b, id, "accept");
  const [{ id: ship }] = await k.sql("SELECT id FROM friendships WHERE $1 IN (account_a, account_b)", [a.accountId]);
  await k.sql("UPDATE friendships SET since = now() - interval '30 hours' WHERE id = $1", [ship]);
  const consent = await k.people.send("PUT", `/v1/friendships/${ship}/call-consent`, a, { friendshipId: ship, enabled: true });
  const messages = await k.people.send("GET", `/v1/friendships/${ship}/messages`, a);
  say("NO WARM-UP", { reply: reply.body, consent: [consent.statusCode, consent.body], messages: messages.body });
  expect(messages.body).not.toContain("ask_song");
  expect(consent.statusCode).not.toBe(200);
});

it("the database refuses a half question and one asked by somebody else", async () => {
  const [a, b] = await two();
  await act(b, (await ask(a, b, "ask_song")).json().id, "accept");
  for (const set of ["opener_asked_by = NULL", "opener_prompt_id = NULL", "opener_asked_by = 'acct_other'",
    "opener_asked_by = NULL, opener_prompt_id = NULL, opener_language = 'ur'"]) {
    await expect(k.sql(`UPDATE friendships SET ${set} WHERE $1 IN (account_a, account_b)`, [a.accountId])).rejects.toMatchObject({ code: "23514" });
  }
});
