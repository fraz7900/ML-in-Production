// T-053 K3a3: what staff read is true (F-T-053-336 to 342). People register, register again, delete and block through the
// real routes.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { lift, suspend } from "./decide.js";
import { inForce, type Friendship } from "./read.js";
import { declineReport, readReport, type ReportView } from "./report.js";

describe.skipIf(skipDbTests)("what staff read is true", { timeout: 120_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const staff = { staff: "s1" };
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  // The phone of `who` registers again, as after a reinstallation.
  async function reinstall(who: Person, handle: string): Promise<Person> {
    const installId = randomUUID();
    await sql("UPDATE accounts SET install_hash = $2 WHERE id = $1",
      [who.accountId, createHash("sha256").update(installId).digest("hex")]);
    const payload = { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true };
    const first = await app.inject({ method: "POST", url: "/v1/accounts", payload });
    const existing = first.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()];
    const reply = existing === undefined ? first : await app.inject({ method: "POST", url: "/v1/accounts", payload,
      headers: { [CLOSE_ACCOUNT_HEADER]: String(existing) } });
    if (reply.statusCode >= 300) throw new Error(`register again as ${handle}: ${reply.statusCode} ${reply.body}`);
    return RegisterResponse.parse(reply.json());
  }
  const reportIds = async () => (await sql("SELECT id FROM reports")).map((row) => row.id as string);
  async function report(by: Person, about: Person, body: object = {}): Promise<string> {
    const before = new Set(await reportIds());
    const reply = await people.send("POST", "/v1/reports", by,
      { targetAccountId: about.accountId, context: "profile", category: "other", ...body });
    expect(reply.statusCode).toBe(204);
    // The id this request added: the newest time is not certain to be its row.
    const added = (await reportIds()).filter((id) => !before.has(id));
    expect(added).toHaveLength(1);
    return added[0]!;
  }
  const remove = async (who: Person) => expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
  const decisions = () => ({ pool: suite.pool, delivery: new Delivery(undefined) });
  const bar = (id: string) => suspend(decisions(), "s1", id, { reason: "rules", until: "until_lifted" });
  async function view(id: string, reader: { staff: string; account?: string } = staff): Promise<ReportView> {
    const answer = await readReport(suite.pool, reader, id, { confirmed: true });
    if (answer.answer !== "shown") throw new Error(answer.answer);
    return answer.view;
  }
  async function barred(accountId: string) {
    for (let page = 0; ; page++) {
      const answer = await inForce(suite.pool, staff, page);
      if (answer.answer !== "shown") throw new Error(answer.answer);
      const line = answer.view.list.find((row) => row.accountId === accountId);
      if (line || answer.view.list.length === 0) return line;
    }
  }

  it("shows the handle of the living account, never a name with an account id in it", async () => {
    const [a, b] = [await people.person(), await people.person()];
    const id = await report(a, b);
    const [again, newer] = [await reinstall(a, a.handle), await reinstall(b, b.handle)];
    const seen = await view(id);
    expect([seen.reporter.handle, seen.reported.handle]).toEqual([{ unframed: a.handle }, { unframed: b.handle }]);
    expect(JSON.stringify(seen)).not.toContain(a.accountId);
    // With no account left, there is no handle to show.
    await remove(again);
    await remove(newer);
    const gone = await view(id);
    expect([gone.reporter.handle, gone.reported.handle]).toEqual([null, null]);
    expect(JSON.stringify(gone)).not.toContain("closed.");
  });

  it("says deleted by the person of the account whose status it shows", async () => {
    const [a, b] = [await people.person(), await people.person()];
    const id = await report(a, b);
    await remove(await reinstall(b, `n_${b.handle}`));
    expect((await view(id)).reported).toMatchObject({ status: "closed", deletedByPerson: true, newerAccount: false });
  });

  // A small generator with a fixed seed, so that a failure comes again.
  let seed = 20_261_225;
  const pick = <T>(list: T[]): T => list[(seed = (seed * 48_271) % 2_147_483_647) % list.length]!;

  it("says the same of one person in a report and in what is in force, over random histories", async () => {
    let replaced = 0;
    for (let history = 0; history < 12; history++) {
      const [a, b] = [await people.person(), await people.person()];
      const id = await report(a, b);
      let living = b;
      let state: "active" | "suspended" | "closed" = "active";
      let deleted = false;
      const steps: string[] = [];
      for (let step = 0; step < 5 && state !== "closed"; step++) {
        const act: string = pick(state === "active" ? ["again", "again", "delete", "suspend"]
          : deleted ? ["lift"] : ["delete", "lift"]);
        steps.push(act);
        // The route limits how many accounts one phone makes; a refused registration changes nothing.
        if (act === "again") {
          living = await reinstall(living, pick([living.handle, `r${history}${step}_${living.handle}`.slice(0, 20)]))
            .then((next) => { replaced += 1; return next; }, (error: Error) => {
              if (!error.message.endsWith('400 {"error":"invalid_request"}')) throw error;
              return living;
            });
        }
        if (act === "suspend") expect((await bar(living.accountId)).answer).toBe("done");
        if (act === "delete") await remove(living);
        if (act === "lift") expect((await lift(decisions(), "s1", living.accountId)).answer).toBe("done");
        if (act === "suspend") state = "suspended";
        if (act === "delete") [deleted, state] = [true, state === "suspended" ? "suspended" : "closed"];
        if (act === "lift") state = deleted ? "closed" : "active";

        const reported = (await view(id)).reported;
        const where = `history ${history}: ${steps.join(", ")}`;
        expect.soft(reported, where).toMatchObject({ status: state, deletedByPerson: deleted,
          handle: state === "closed" ? null : { unframed: living.handle } });
        const line = await barred(living.accountId);
        expect.soft(line?.status, where).toBe(state === "suspended" ? "suspended" : undefined);
        if (line) {
          expect.soft([line.handle, line.deletedByPerson], where).toEqual([reported.handle, reported.deletedByPerson]);
        }
      }
    }
    expect(replaced).toBeGreaterThan(8);
  });

  it("counts the other reports apart: by other people, by this reporter, and those closed against the reporter", async () => {
    const [a, b, c] = [await people.person(), await people.person(), await people.person()];
    const id = await report(a, b);
    for (let i = 0; i < 3; i++) await report(a, b);
    const closed = await report(c, b, { category: "spam_or_scam" });
    await sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's1', outcome = 'false_report' WHERE id = $1",
      [closed]);
    expect((await view(id)).others).toEqual({ reports: 4, otherPeople: 1, byThisReporter: 3, noBreach: 0, falseReports: 1,
      categories: [{ category: "other", reports: 3, people: 1 }, { category: "spam_or_scam", reports: 1, people: 1 }] });
  });

  it("shows a friendship with its end, the one with the living account first", async () => {
    const [a, b] = [await people.person(), await people.person()];
    const accept = async (other: Person) => {
      const request = await people.askFriend(a, other);
      await people.send("POST", `/v1/friend-requests/${request.id}/actions`, other, { requestId: request.id, action: "accept" });
    };
    await accept(b);
    const id = await report(a, b);
    expect((await view(id)).friendship).toEqual({ since: expect.any(Date), until: null, closed: false, hiddenWhileBarred: false });
    expect((await people.block(a, b)).statusCode).toBe(204);
    expect((await view(id)).friendship).toEqual({ since: expect.any(Date), until: expect.any(Date), closed: false, hiddenWhileBarred: false });
    const [c, d] = [await people.person(), await people.person()];
    const about = await report(c, d);
    const newer = await reinstall(d, `z_${d.handle}`);
    for (const [other, since] of [[d, "90 days"], [newer, "1 day"]] as const) {
      await sql(`INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, LEAST($2, $3) COLLATE "C",
        GREATEST($2, $3) COLLATE "C", now() - $4::interval) ON CONFLICT DO NOTHING`,
      [newOpaqueId("fshp"), c.accountId, other.accountId, since]);
    }
    expect(Date.now() - ((await view(about)).friendship as Friendship).since.getTime()).toBeLessThan(2 * 86_400_000);
  });

  it("opens a report whose call is no longer stored", async () => {
    const [a, b] = [await people.person(), await people.person()];
    const call = newOpaqueId("call");
    await sql("INSERT INTO call_refs (id) VALUES ($1)", [call]);
    const id = await report(a, b);
    await sql("UPDATE reports SET context = 'call', call_id = $2 WHERE id = $1", [id, call]);
    expect((await view(id)).call).toBe("not_stored");
  });

  it("writes a no only for a report that is there and raises the question", async () => {
    const [me, a, b] = [await people.person(), await people.person(), await people.person()];
    const reader = { staff: "s1", account: me.accountId };
    const [strangers, mine] = [await report(a, b), await report(a, me)];
    const before = await sql("SELECT count(*)::int AS n FROM staff_log");
    expect([await declineReport(suite.pool, reader, newOpaqueId("rpt")), await declineReport(suite.pool, reader, mine),
      await declineReport(suite.pool, reader, strangers)])
      .toEqual([{ answer: "not_found" }, { answer: "about_you" }, { answer: "not_asked" }]);
    expect(await sql("SELECT count(*)::int AS n FROM staff_log")).toEqual(before);
  });

  it("does not ask because one of the two has blocked the reader", async () => {
    const [me, a, b] = [await people.person(), await people.person(), await people.person()];
    const reader = { staff: "s1", account: me.accountId };
    const id = await report(a, b);
    expect((await people.block(a, me)).statusCode).toBe(204);
    expect((await readReport(suite.pool, reader, id)).answer).toBe("shown");
    expect((await people.block(me, b)).statusCode).toBe(204);
    expect((await readReport(suite.pool, reader, id)).answer).toBe("you_know_them");
  });
});
