// T-052 S7, slice 2: two worlds that differ in one thing. In one, the other people of L block L; in the other they delete
// their accounts. On days 1 to 30 every answer L can get is the same. TIME is moved back in each world's own schema, not
// waited for, as test-s7-model.ts says; the routes, the job (ERASING=all) and the database are the real ones.
import { randomUUID } from "node:crypto";
import type { HTTPMethods } from "fastify";
import { describe, expect, it, vi } from "vitest";

import { Delivery } from "../../delivery.js";
import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { world } from "./test-s7-world.js";

const DAYS = [1, 3, 15, 17, 27, 28, 30];

// Routes of the running app that are not asked here: nothing of a second person can come back from them.
const NOT_ASKED = [
  "GET /health", "GET /healthz", "GET /readyz",                                         // about the server
  "POST /livekit/webhook",                                                              // LiveKit's, not a person's
  "POST /v1/accounts", "DELETE /v1/account", "POST /v1/session/renew", "DELETE /v1/session",    // L's own account
  "PUT /v1/me/profile", "PUT /v1/me/call-settings", "PUT /v1/me/practice",                      // L's own settings
];

function routes(tree: string): string[] {
  const path: string[] = [];
  return tree.split("\n").flatMap((line) => {
    const found = /^((?:[│ ] {3})*)[├└]── (\S+)(?: \(([^)]*)\))?/.exec(line);
    if (!found) return [];
    path.length = found[1]!.length / 4;
    path.push(found[2]!);
    const url = path.join("").replace(/(.)\/$/, "$1");
    return (found[3] ?? "").split(", ").filter((method) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(method))
      .map((method) => `${method} ${url}`);
  });
}

// A word counts only when it stands alone, so that no part of a longer one (`weekend_100`) is taken for an id.
const CHANCE =
  /(?<![A-Za-z0-9_-])(?:(?:acct|fshp|call|freq|msg|rpt|treq|fr|evt)_[A-Za-z0-9_-]{16,}|end_\d+|cr1_[A-Za-z0-9_-]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![A-Za-z0-9_-])/g;
const BIO = "my weekend_100 plan";               // C's, in both worlds: it must reach L's answers unchanged

// THE ONE FUNCTION that takes out what differs by chance: ids and handles become the story's names, one to one (an id,
// receipt or UUID that the story did not make gets the next number where it is first seen, so equal stays equal and
// different stays different), a time becomes its age in whole hours (finer would make the comparison red by chance on a
// slow computer), and the discovery list, which the server orders by random account ids, is ordered by name. Nothing else
// is touched. `blank` numbers nothing: it is for ordering events.
function named(body: string, names: Map<string, string>, discovery: boolean, blank = false): string {
  const text = body
    .replace(CHANCE, (word) => {
      const known = names.get(word);
      if (known !== undefined) return known;
      if (blank) return "*";
      const kind = word.startsWith("cr1_") ? "receipt" : /^[0-9a-f]{8}-/.test(word) ? "uuid" : "new";
      names.set(word, `<${kind}#${names.size}>`);
      return names.get(word)!;
    })
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, (at) => `h${Math.round((Date.now() - Date.parse(at)) / 3_600_000)}`);
  if (!discovery) return text;
  const page = JSON.parse(text) as { items: unknown[] };
  return JSON.stringify({ ...page, items: page.items.map((item) => JSON.stringify(item)).sort() });
}

/** L with five other people, who all do the same thing to L in this world; C does nothing and stays. */
async function story(how: "blocks" | "deletes") {
  const w = await world(1);
  const [L, D, E, F, G, H, C, K] = w.everyone as [Person, Person, Person, Person, Person, Person, Person, Person];
  const names = new Map<string, string>();
  for (const [letter, who] of Object.entries({ L, D, E, F, G, H, C, K })) {
    const [row] = (await w.eyes.query("SELECT handle FROM accounts WHERE id = $1", [who.accountId])).rows;
    names.set(who.accountId, letter).set(row.handle, `@${letter}`);
  }
  // Saved profiles, or nobody is in the list of people and every profile is "not found" in both worlds.
  for (const who of [L, D, E, F, G, H, C, K]) {
    await w.send("PUT", "/v1/me/profile", who, { interests: ["chess"], languages: ["en"], ...(who === C && { bio: BIO }) });
  }
  const d = await w.friends(L, D);
  await w.v3(L, d, true);
  await w.v3(D, d, true);
  const hungUp = (await w.call(d, D, L, "hangup"))!;
  const rang = (await w.call(d, L, D, "rang out"))!;
  const g = await w.friends(L, G);
  const c = await w.friends(L, C);
  const withC = (await w.call(c, C, L, "hangup"))!;
  const fromE = (await w.request(E, L))!.id;
  const toF = (await w.request(L, F))!.id;
  await w.request(L, H);
  const k = await w.friends(L, K);
  const messages = (await w.eyes.query("SELECT id, sender FROM messages WHERE friendship_id = $1 ORDER BY sent_at, id", [d]))
    .rows as { id: string; sender: string }[];
  messages.forEach(({ id }, i) => names.set(id, `msg${i}`));
  (await w.eyes.query("SELECT id FROM messages WHERE friendship_id <> $1 ORDER BY sent_at, id", [d])).rows
    .forEach(({ id }, i) => names.set(id, `other-msg${i}`));
  for (const [id, label] of [[d, "f(L,D)"], [g, "f(L,G)"], [c, "f(L,C)"], [hungUp, "call1"], [rang, "call2"],
    [withC, "callC"], [k, "f(L,K)"]]) names.set(id!, label!);
  for (const r of (await w.eyes.query("SELECT id, sender, recipient FROM friend_requests")).rows) {
    names.set(r.id, `r(${names.get(r.sender)}>${names.get(r.recipient)})`);
  }
  await w.round();
  const start = w.m.v;
  // What the server says to L unasked: the events of an old and of a new app, and the pushes.
  const told: string[] = [];
  await w.app.ready();
  for (const version of ["yaarian.v1", "yaarian.v3"]) {
    const socket = await w.app.injectWS("/v1/events",
      { headers: { "sec-websocket-protocol": `${version}, ${L.sessionToken}` } });
    socket.on("message", (data) => told.push(`${version} event ${String(data)}`));
  }
  const pushes = vi.mocked(Delivery.prototype.standard);
  const rings = vi.mocked(Delivery.prototype.voip);
  let pushed = pushes.mock.calls.filter(([to]) => to === L.accountId).length;
  const rung = rings.mock.calls.filter(([to]) => to === L.accountId).length;
  // Sorted: the server sends to several sockets and queues at once, so the order is chance.
  async function unasked(): Promise<string[]> {
    await w.quiet();
    await new Promise((resolve) => setTimeout(resolve, 250));
    const toL = pushes.mock.calls.filter(([to]) => to === L.accountId);
    const fresh = toL.slice(pushed).map(([, payload]) => `push ${JSON.stringify(payload)}`);
    pushed = toL.length;
    const more = rings.mock.calls.filter(([to]) => to === L.accountId).length - rung;
    // Ordered with the new ids blanked before they are numbered, so that their chance values order nothing.
    const order = (line: string) => named(line, names, false, true);
    return [...told.splice(0), ...fresh, `rings ${more}`].sort((a, b) => order(a).localeCompare(order(b)))
      .map((line) => named(line, names, false)).sort();
  }
  for (const other of [D, E, F, G, H, K]) await (how === "blocks" ? w.block(other, L) : w.remove(other));
  await w.round();

  const asked = new Set<string>(["GET /v1/events"]);
  const writer = randomUUID();
  const theirs = messages.find(({ sender }) => sender === D.accountId)!.id;
  // A line is named when the whole look is done, in the order of its place: the order the replies came in names nothing.
  async function line(day: number, route: string, url: string, payload?: object, headers?: object) {
    const method = route.split(" ")[0] as HTTPMethods;
    asked.add(route);
    const reply = await w.send(method, url, L, payload, headers);
    const what = `${method} ${url}${payload ? ` ${JSON.stringify(payload)}` : ""}`;
    const head = JSON.stringify(Object.entries(reply.headers)
      .filter(([key]) => !["date", "x-request-id", "content-length"].includes(key)).sort());
    return () => `day ${day} ${named(what, names, false).replace(/"op":"<uuid#\d+>",?/, "")} -> ${reply.statusCode} ${
      named(reply.body, names, route === "GET /v1/discovery" && reply.statusCode === 200)} ${named(head, names, false)}`;
  }
  const theirReport = (day: number, more: object) => line(day, "POST /v1/reports", "/v1/reports",
    { targetAccountId: D.accountId, category: "harassment", ...more });
  // One more look before 48 hours, at the reports only.
  async function reports(day: number): Promise<string[]> {
    await w.advance(start + day * 24);
    await w.round();
    const lines = [await theirReport(day, { context: "chat", messageId: theirs }),
      await theirReport(day, { context: "call", callId: hungUp })];
    return lines.map((of) => of());
  }
  async function answers(day: number): Promise<string[]> {
    const lines: (() => string)[] = [];
    const ask = async (...of: [string, string, object?, object?]) => { lines.push(await line(day, ...of)); };
    // The version 3 consent GET only reads and answers after a fixed 2 s, so these go after the other reads, two at a
    // time, and their lines are put back in their places. Two, because the app gives one account two database slots
    // (DB_VIEWER_SLOTS) and this GET keeps its slot for the 2 s: a third would end as 503. The other reads go one by
    // one, and the v1 and v2 consent GETs may write the warm-up. No read moves across a write.
    async function reads() {
      for (const url of ["/v1/friendships", "/v1/friend-requests", "/v1/talk-requests", "/v1/me/practice", "/v1/me/profile",
        "/v1/me/call-settings", "/v1/account/status", "/v1/catalog"]) await ask(`GET ${url}`, url);
      await ask("GET /v1/discovery", "/v1/discovery?languages=en&interests=chess");
      await ask("GET /v1/talk-requests/:id", `/v1/talk-requests/treq_${"a".repeat(22)}`);
      for (const who of [D, E, F, G, H, C, K]) await ask("GET /v1/profiles/:accountId", `/v1/profiles/${who.accountId}`);
      const held: { at: number; url: string }[] = [];
      for (const f of [d, g, c, k]) {
        await ask("GET /v1/friendships/:id/messages", `/v1/friendships/${f}/messages`);
        for (const version of ["v1", "v2"]) {
          await ask(`GET /${version}/friendships/:id/call-consent`, `/${version}/friendships/${f}/call-consent`);
        }
        held.push({ at: lines.push(() => "") - 1, url: `/v3/friendships/${f}/call-consent` });
      }
      for (const id of [hungUp, rang, withC]) await ask("GET /v1/calls/:callId", `/v1/calls/${id}`);
      for (const two of [held.slice(0, 2), held.slice(2)]) {
        await Promise.all(two.map(async ({ at, url }) => {
          lines[at] = await line(day, "GET /v3/friendships/:id/call-consent", url, undefined, { "consent-writer": writer });
        }));
      }
    }
    // What L can still try towards the others. The same is tried in both worlds, so what one of them writes is in both.
    async function writes() {
      for (const more of [{ context: "chat", messageId: theirs }, { context: "call", callId: hungUp },
        { context: "profile" }]) lines.push(await theirReport(day, more));
      // K does as D, and L removes K on the first day. D's friendship stays untouched until the last day.
      if (day === DAYS[0]) await ask("DELETE /v1/friendships/:id", `/v1/friendships/${k}`);
      await ask("POST /v1/friendships/:id/messages", `/v1/friendships/${d}/messages`, { friendshipId: d, text: "late" });
      for (const version of ["v1", "v2"]) {
        await ask(`PUT /${version}/friendships/:id/call-consent`, `/${version}/friendships/${d}/call-consent`,
          { friendshipId: d, enabled: false });
      }
      await ask("PUT /v3/friendships/:id/call-consent", `/v3/friendships/${d}/call-consent`,
        { friendshipId: d, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1 });
      for (const version of ["v2", "v3"]) {
        await ask(`POST /${version}/friendships/:id/call-consent/confirm`,
          `/${version}/friendships/${d}/call-consent/confirm`, { receipt: `cr1_${"A".repeat(342)}` });
      }
      await ask("POST /v1/calls", "/v1/calls", { friendshipId: d });
      for (const id of [hungUp, rang]) {
        await ask("POST /v1/calls/:callId/token", `/v1/calls/${id}/token`);
        for (const action of ["accept", "end"]) {
          await ask("POST /v1/calls/:callId/actions", `/v1/calls/${id}/actions`, { callId: id, action });
        }
      }
      for (const who of [D, E, F]) {
        await ask("POST /v1/friend-requests", "/v1/friend-requests", { to: who.accountId, introPromptId: "new_here" });
      }
      const act = (id: string, action: string) => ask("POST /v1/friend-requests/:id/actions",
        `/v1/friend-requests/${id}/actions`, { requestId: id, action });
      await act(fromE, "accept");
      if (day === 3) { await act(fromE, "decline"); await act(toF, "cancel"); }   // H's request stays untouched
      await ask("POST /v1/talk-requests", "/v1/talk-requests",
        { to: D.accountId, kind: "practice", language: "en", promptId: "practice_short",
          idempotencyKey: "0".repeat(8) + "-0000-4000-8000-" + "0".repeat(12) });
      await ask("POST /v1/talk-requests/:id/actions", `/v1/talk-requests/treq_${"a".repeat(22)}/actions`,
        { requestId: `treq_${"a".repeat(22)}`, action: "cancel" });
      // A block hides what lies behind it: G early, so that its effect is seen on every later day, the rest at the end.
      if (day === DAYS.at(-1)) await ask("DELETE /v1/friendships/:id", `/v1/friendships/${d}`);
      for (const who of day === DAYS.at(-1) ? [D, E, F, G, H] : [G]) {
        await ask("POST /v1/blocks", "/v1/blocks", { accountId: who.accountId });
      }
    }
    await w.advance(start + day * 24);
    await w.round();
    const hear = async () => lines.push(...(await unasked()).map((heard) => () => `day ${day} ${heard}`));
    await hear();
    await reads();
    await writes();
    await hear();
    await reads();
    return lines.map((of) => of());
  }
  return { w, answers, reports, asked, D, d, start };
}

describe.skipIf(skipDbTests)("T-052 S7: two worlds, a block and a deletion", () => {
  it("answers L the same on days 1 to 30 whether the others blocked L or deleted their accounts", async () => {
    vi.spyOn(Delivery.prototype, "standard");
    vi.spyOn(Delivery.prototype, "voip");
    // Side by side: each has its own schema and app, and what the shared spies saw is counted for its own L only.
    const [blocks, deletes] = await Promise.all([story("blocks"), story("deletes")]);
    let first: unknown;
    try {
      const differ: string[] = [];
      const compare = (a: string[], b: string[], day: number) => {
        expect(b.length, `day ${day}: as many answers`).toBe(a.length);
        a.forEach((line, i) => { if (line !== b[i]) differ.push(`blocks:  ${line}\ndeletes: ${b[i]}`); });
        expect(a.filter((line) => line.includes("invalid_request")), "a probe the server cannot read").toEqual([]);
      };
      for (const day of DAYS) {
        if (day === 3) compare(...await Promise.all([blocks.reports(47 / 24), deletes.reports(47 / 24)]), 47 / 24);
        const [a, b] = await Promise.all([blocks.answers(day), deletes.answers(day)]);
        compare(a, b, day);
        // Not the same because both are empty: what stays is there to be seen.
        const has = (start: string, part: string) => a.some((line) => line.startsWith(`day ${day} ${start} -> 200`)
          && line.includes(part));
        expect([has("GET /v1/friendships", "f(L,C)"), has("GET /v1/friendships/f(L,C)/messages", "other-msg"),
          has("GET /v1/profiles/C", "@C") && has("GET /v1/profiles/C", BIO),
          has("GET /v1/discovery?languages=en&interests=chess", "@C"),
          day < 16 ? has("GET /v1/friend-requests", "r(L>H)") : true,
          day === 1 ? a.some((line) => line.includes('event {') && line.includes('"friend.request.updated"')) : true],
        `day ${day}: the answers have content`).toEqual([true, true, true, true, true, true]);
      }
      expect(differ.slice(0, 12), `${differ.length} answers differ between the worlds`).toEqual([]);

      // The two worlds did part behind the answers: the job erased the one profile and not the other.
      const erased = async (of: typeof blocks) => (await of.w.eyes.query(
        `SELECT profile_erased_at IS NOT NULL AS profile, (SELECT count(*)::int FROM messages WHERE friendship_id = $2) AS messages
         FROM accounts WHERE id = $1`, [of.D.accountId, of.d])).rows[0];
      expect([await erased(blocks), await erased(deletes)]).toEqual([{ profile: false, messages: 0 },
        { profile: true, messages: 0 }]);
      const all = routes(blocks.w.app.printRoutes({ commonPrefix: false }));
      expect(all, "the route tree was not read").toContain("GET /v1/discovery");
      expect(all.filter((route) => !blocks.asked.has(route) && !NOT_ASKED.includes(route)), "a route nobody asks").toEqual([]);
    } catch (error) {
      first = error;
      throw error;
    } finally {
      await Promise.all([blocks.w.close(first), deletes.w.close(first)]);
    }
  }, 600_000);
});
