// T-052 S7: twelve people, fixed cases and a seeded random run, over the real routes and the server's own erasing loop
// with ERASING=all. The model, the clock and the commit watcher are in test-s7-model.ts (its header says how time moves);
// the running app and the acts are in test-s7-world.ts, the journal of writes in test-s7-journal.ts. It runs seed 1.
// By hand: S7_SEED=7. Many seeds: S7_SEEDS=40.
// Seed 18004 once lost both people of the clock case to the random deletions; C and F are now kept for it (F-T-052-2100).
import { describe, expect, it } from "vitest";

import { preserve } from "../../staff/decide.js";
import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { runEraseCommand } from "./main.js";
import { H } from "./test-s7-model.js";
import { world } from "./test-s7-world.js";

const SEEDS = process.env.S7_SEED ? [Number(process.env.S7_SEED)]
  : Array.from({ length: Number(process.env.S7_SEEDS ?? 1) }, (_, i) => i + 1);   // one, to stay under a minute
const RANDOM_STEPS = 30;

// Every route of the running app that is not a read, by who it writes for.
const TRIED = ["/v1/blocks", "/v1/calls", "/v1/calls/:callId/actions", "/v1/calls/:callId/token", "/v1/friend-requests",
  "/v1/friend-requests/:id/actions", "/v1/friendships/:id", "/v1/friendships/:id/call-consent", "/v1/friendships/:id/messages", "/v1/reports",
  "/v1/talk-requests", "/v1/talk-requests/:id/actions", "/v2/friendships/:id/call-consent",
  "/v2/friendships/:id/call-consent/confirm", "/v3/friendships/:id/call-consent",
  "/v3/friendships/:id/call-consent/confirm"];
// One's own account, session and settings, and LiveKit's webhook: none names a second person.
const OWN = ["/v1/account", "/v1/accounts", "/v1/session", "/v1/session/renew", "/v1/me/profile", "/v1/me/call-settings",
  "/v1/me/practice", "/livekit/webhook"];
function writeRoutes(tree: string) {
  const path: string[] = [];
  return tree.split("\n").flatMap((line) => {
    const found = /^((?:[│ ] {3})*)[├└]── (\S+)(?: \(([^)]*)\))?/.exec(line);
    if (!found) return [];
    path.length = found[1]!.length / 4;
    path.push(found[2]!);
    return /POST|PUT|PATCH|DELETE/.test(found[3] ?? "") ? [path.join("").replace(/(.)\/$/, "$1")] : [];
  });
}

describe.skipIf(skipDbTests)("T-052 S7: the model of the erasing job", () => {
  it.each(SEEDS)("seed %i keeps what must stay and erases what is due, and no earlier", async (seed) => {
    const w = await world(seed);
    const { m, say, everyone, eyes } = w;
    const [A, B, C, D, E, F, G, HH, I, J, K, L] = everyone as [Person, Person, Person, Person, Person, Person, Person,
      Person, Person, Person, Person, Person];
    const rows = async (query: string, values: unknown[] = []) => (await eyes.query(query, values)).rows;
    let first: unknown;
    try {
      // ---- the fixed cases. Everybody saves a profile and one chat opens with a question: there is something to empty.
      for (const who of everyone) await w.profile(who);
      expect(await rows("SELECT id FROM accounts WHERE bio = '' OR NOT profile_set"), say()).toEqual([]);
      const ab = await w.friends(A, B, "ask_song");
      expect((await rows("SELECT opener_asked_by AS by FROM friendships WHERE id = $1", [ab]))[0].by, say()).toBe(A.accountId);
      expect((await w.v3(A, ab, true)).statusCode, say()).toBe(200);
      await w.call(ab, A, B, "hangup");
      const cd = await w.friends(C, D);
      await w.call(cd, C, D, "decline");
      await w.call(cd, D, C, "cancel");
      const receipt = (await w.send("GET", `/v2/friendships/${cd}/call-consent`, C)).json<{ receipt: string }>().receipt;
      const ef = await w.friends(E, F);
      const heldCall = (await w.call(ef, F, E, "stuck"))!;
      const gh = await w.friends(G, HH);
      const reportedCall = (await w.call(gh, HH, G, "hangup"))!;
      const said = (await rows("SELECT id FROM messages WHERE friendship_id = $1 AND sender = $2", [gh, HH.accountId]))[0].id;
      for (const what of [{ context: "chat", messageId: said }, { context: "call", callId: reportedCall }]) {
        const reply = await w.send("POST", "/v1/reports", G, { targetAccountId: HH.accountId, category: "harassment", ...what });
        expect(reply.statusCode, say()).toBe(204);
      }
      // The copy of the reported message, which outlives the message.
      const evidence = () => rows("SELECT id, evidence_text FROM reports ORDER BY id");
      const copied = await evidence();
      expect(copied.map((r) => r.evidence_text), `${say()} no copy of the message`).toContain("hello");
      const [{ id: kept }] = await rows("SELECT id FROM reports WHERE call_id = $1", [reportedCall]);
      expect((await preserve(w.staff, "s7", kept)).answer, say()).toBe("done");
      const ij = await w.friends(I, J);
      await w.call(ij, I, J, "rang out");
      await w.call(ij, J, I, "lost");
      const kl = await w.friends(K, L);
      await w.call(kl, L, K, "suspend");
      await w.request(A, C);
      await w.request(B, D, "decline");
      await w.request(E, G, "cancel");
      await w.clock(1);
      await w.call(cd, D, C, "block");
      await w.probe(C, D, cd, receipt);
      await w.probe(D, C, cd);                 // the blocked person tries too
      await w.round();
      await w.clock(1);
      await w.remove(A);                       // both of a pair delete: B does later
      await w.probe(B, A, ab);
      await w.remove(E);                       // the room of their call never settles
      await w.probe(F, E, ef);
      expect(await w.suspended(HH), say()).toBe("done");
      await w.remove(HH);                      // deletes while suspended; the call of theirs is the reported one
      expect(await w.lifted(HH), say()).toBe("done");
      await w.probe(G, HH, gh);
      await w.call(kl, L, K, "delete");
      await w.probe(L, K, kl);
      await w.code(A, 1);                      // names a deleted account and is soon gone
      await w.code(undefined, 40);             // still in its time on day 30: must stay until a day after its end
      await w.round();

      // ---- the rest is random: who acts, how, and how much time goes by. I and J stay a living pair; C and F are kept
      // alive and apart for the clock case.
      const kept2 = (who: Person) => [I, J, C, F].includes(who);
      let state = seed >>> 0;
      const random = (below: number) => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (((t ^ (t >>> 14)) >>> 0) / 4294967296 * below) | 0;
      };
      const living = () => everyone.filter((p) => !m.deleted.has(p.accountId));
      const pick = <T,>(from: T[]) => from[random(from.length)]!;
      const open = () => [...m.pairs].filter(([, p]) => p.ended === undefined && p.a !== I.accountId);
      const barred: Person[] = [];
      let removals = 0;
      for (let step = 0; step < RANDOM_STEPS; step++) {
        const [a, b] = [pick(living()), pick(living())];
        const pair = open().length ? pick(open()) : undefined;
        const [x, y] = pair ? [pair[1].a, pair[1].b].map((id) => everyone.find((p) => p.accountId === id)!) : [];
        const staying = kept2(a);
        const act = random(10);
        if (act === 0 && a !== b && !(staying && kept2(b))) {
          await w.request(a, b, pick(["accept", "accept", "decline", "cancel", undefined]));
        } else if (act === 1 && pair) { w.note(`${w.name(x!)} writes`); await w.message(x!, pair[0]); }
        else if (act === 2 && pair) { w.note(`${w.name(x!)} switches consent`); await w.consent(x!, pair[0], random(2) === 0); }
        else if (act === 3 && pair) {
          for (let i = 0; i < 5; i++) for (const by of [x!, y!]) await w.message(by, pair[0]);
          for (const by of [x!, y!]) await w.consent(by, pair[0], true);
          await w.call(pair[0], x!, y!, pick(["decline", "cancel", "rang out", "hangup", "lost"]), false);
        } else if (act === 4 && pair && random(3) === 0) {
          await w.block(x!, y!);
          await w.probe(x!, y!, pair[0]);
          await w.probe(y!, x!, pair[0]);
        }
        else if (act === 5 && !staying && removals < 2 && !barred.includes(a) && random(3) === 0) { removals++; await w.remove(a); }
        else if (act === 6 && !staying && barred.length === 0) { if (await w.suspended(a) === "done") barred.push(a); }
        else if (act === 7 && barred.length) { await w.lifted(barred.pop()!); }
        else await w.advance(m.v + 1 + random(20));
        await w.round();
      }
      for (const who of barred) expect(await w.lifted(who), say()).toBe("done");

      // ---- the clock. Ahead by 23 h the job goes on; by 25 h it waits until a person says so; back by 25 h it waits.
      const late = await w.friends(C, F);
      await w.call(late, C, F, "hangup");       // an old call id for the probe after the erasure
      await w.round();
      await w.clock(23);
      w.newLoop();
      await w.round();
      await w.block(C, F);
      expect(m.pairs.get(late)!.ended, `${say()} the block did not end the pair`).toBeDefined();
      await w.advance(m.v + H.erase - 0.5);     // half an hour before anything of theirs may go
      await w.clock(25);
      w.newLoop();
      const stored = async () => (await rows("SELECT line FROM erase_line"))[0].line.getTime() as number;
      const lineBefore = await stored();
      await w.round();                          // waits: round() checks that the job changed nothing, and its word
      expect(await stored(), `${say()} the line moved without go-on`).toBe(lineBefore);
      const out: string[] = [];
      await w.onlyTheLine(async (pool) =>
        expect(await runEraseCommand(pool, ["go-on", "--yes"], (line) => out.push(line)), `${say()} ${out}`).toBe(0));
      expect(m.moveLine(true)).toBe(true);
      expect(Math.abs(Date.now() - H.erase * 3_600_000 - await stored()), say()).toBeLessThan(300_000);
      await w.round();
      expect(await rows("SELECT id FROM messages WHERE friendship_id = $1", [late]), `${say()} go-on`).toEqual([]);
      await w.clock(-25);
      w.newLoop();
      await w.round();
      await w.probe(C, F, late);                // nothing ended or erased opens again
      await w.probe(F, C, late);
      await w.clock(25);
      await w.round();

      // ---- the later deletions, then every boundary the model knows
      if (!m.deleted.has(B.accountId)) await w.remove(B);
      await w.advance(m.v + 40);
      if (!m.deleted.has(D.accountId)) await w.remove(D);   // D, whom C blocked, deletes later
      await w.round();
      await w.runOut();
      const end = await w.round();

      // ---- the end
      expect(w.count.sameLoop, "no round with the same loop across a step of time").toBeGreaterThan(0);
      expect(w.count.commits, "the watcher saw no commit").toBeGreaterThan(50);
      expect(w.count.either, "the model never had an 'either'").toBeGreaterThan(0);
      expect(m.due(end, say), `${say()} still 'either' after the last boundary`).toEqual([]);
      const shell = new Set<string>();
      for (const [account] of m.deleted) {
        const row = end.get("accounts")!.get(account)!;
        expect(row.profile_erased_at, `${say()} no profile step`).not.toBeNull();
        expect([row.interests, row.languages, row.bio, row.quiet_hours, row.client_version, row.email_confirmed_at,
          row.terms_version], `${say()} the shell`).toEqual([[], [], "", null, null, null, null]);
        shell.add(JSON.stringify([row.declared_adult, row.age_assurance, row.receive_calls, row.practice_requests,
          row.call_settings_revision, row.profile_set]));
        if (m.held(account)) expect(row.erased_at, `${say()} finished while a room is open`).toBeNull();
        else {
          expect(row.erased_at, `${say()} not finished: ${m.left(account, end)}`).not.toBeNull();
          expect(m.left(account, end), say()).toEqual([]);
        }
      }
      expect(shell.size, `${say()} one fixed value for all`).toBe(1);
      expect(m.held(E.accountId), say()).toBe(true);
      expect([end.get("calls")!.get(heldCall)?.state, end.get("friendships")!.has(ef),
        [...end.get("call_participants")!.values()].some((r) => r.call_id === heldCall)], `${say()} held`)
        .toEqual(["ended", true, true]);
      // Every copy of the run, those of the probes too, is at the end what it was when its report was made.
      const made = (await w.writes.since(0)).filter((r) => r.t === "reports" && r.op === "INSERT")
        .map((r) => ({ id: r.became.id, evidence_text: r.became.evidence_text }));
      expect(made.length, `${say()} no report of a probe`).toBeGreaterThan(copied.length);
      const now = await evidence();
      expect(made.map((c) => now.find((r) => r.id === c.id)), `${say()} a copy changed`).toEqual(made);
      expect([...w.heard], say()).toContain("erase_waits_for_room");
      expect(end.get("calls")!.has(reportedCall), say()).toBe(false);
      const [facts] = await rows("SELECT call_kind, call_answered, call_caller, call_at, preserved FROM reports WHERE id = $1",
        [kept]);
      expect([facts.call_kind, facts.call_answered, facts.call_caller, facts.call_at !== null, facts.preserved],
        `${say()} the facts of the reported call`).toEqual(["friend", true, HH.accountId, true, true]);
      expect(end.get("friendships")!.get(ij)!.consent_confirmed_value_a, `${say()} the living pair`).not.toBeUndefined();
      expect((await rows("SELECT count(*)::int AS n FROM consents WHERE friendship_id = $1", [ij]))[0].n, say()).toBe(2);
      expect([...end.get("messages")!.values()].filter((r) => r.friendship_id === ij).length, say()).toBe(10);
      expect(end.get("invitations")!.size, `${say()} codes`).toBe(0);

      const routes = writeRoutes(w.app.printRoutes({ commonPrefix: false }));
      expect(routes, "the route tree was not read").toContain("/v1/calls/:callId/token");
      expect(routes.filter((route) => !TRIED.includes(route) && !OWN.includes(route)), "a write route nobody tries").toEqual([]);
      // Once more when the bare row of a pair is gone too; then every write route was truly sent, before and after.
      await w.probe(G, HH, gh);
      const due = ["before", "after"].flatMap((phase) => TRIED.map((route) =>
        `${phase} ${route === "/v1/friendships/:id" ? "DELETE" : route.endsWith("call-consent") ? "PUT" : "POST"} ${
          route.replace(":callId", ":id")}`));
      due.push("unmarked: block first", "unmarked: removal first");
      expect(due.filter((one) => !w.sent.has(one)), `${say()} never sent`).toEqual([]);
    } catch (error) {
      if (error instanceof Error && !error.message.includes("seed=")) error.message = `${say()}\n${error.message}`;
      first = error;
      throw error;
    } finally {
      await w.close(first);
    }
  }, 600_000);

  // Ledger, F-T-052-906 and 940 (for codes it replaces design §5.5): a code still in its time does not hold up the end of
  // the erasing; one whose end is more than 25 hours ago does. A code itself goes a day after its end, never before (§6).
  it("finishes an account beside a code in its time, and not beside one that ended over 25 hours ago", async () => {
    const w = await world(0);
    let first: unknown;
    try {
      const [A, B] = w.everyone as [Person, Person];
      const stored = async (who: Person) => (await w.eyes.query(`SELECT a.erased_at IS NOT NULL AS done,
        (SELECT count(*)::int FROM invitations i WHERE i.after_account_id = a.id) AS codes
        FROM accounts a WHERE a.id = $1`, [who.accountId])).rows[0];
      const at = w.m.v;
      await w.remove(A);
      await w.remove(B);
      await w.code(A, 40);                      // still in its time on day 30
      await w.code(B, 27);                      // ends a day before the profile step of its account
      await w.advance(at + H.profile - 0.5);    // B's code ended 23.5 h ago and is not yet cleared away
      expect((await stored(B)).codes, w.say()).toBe(1);
      // 25.5 h after its end, at the first round that could finish B, the code is still there: it is judged commit by commit.
      await w.advance(at + H.profile + 1.5);
      await w.advance(at + H.day30 + 1);
      expect([await stored(A), await stored(B)], w.say()).toEqual([{ done: true, codes: 1 }, { done: true, codes: 0 }]);
      await w.runOut();
      expect(await stored(A), w.say()).toEqual({ done: true, codes: 0 });
    } catch (error) {
      first = error;
      throw error;
    } finally {
      await w.close(first);
    }
  }, 60_000);

  it("says late for a call of an ended pair that is still live 60 h on, whatever stands in the room tables", async () => {
    const w = await world(0);
    let first: unknown;
    try {
      const [A, B] = w.everyone as [Person, Person];
      const ab = await w.friends(A, B);
      const id = (await w.call(ab, A, B, "hangup"))!;
      await w.block(A, B);
      // No route leaves a call live after a block: the ending is made lost by hand.
      await w.eyes.query("UPDATE calls SET state = 'accepted', ended_at = NULL, end_kind = NULL WHERE id = $1", [id]);
      w.m.calls.get(id)!.live = true;
      await w.advance(w.m.v + 61);
      // And a room event that has just arrived stands for the call.
      await w.eyes.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
        VALUES ('s7-fresh', 'room_started', extract(epoch FROM now())::bigint, $1, 'RM_s7')`, [id]);
      w.note("a fresh room event for the live call");
      await w.round();
    } catch (error) {
      first = error;
      throw error;
    } finally {
      await w.close(first);
    }
  }, 60_000);
});
