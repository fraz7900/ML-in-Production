// The phone afterwards, reports and staff afterwards, and what the log says.
import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { createInvitation } from "@src/auth/invitations.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { ban, lift, preserve, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("the phone, the reports and the staff afterwards", () => {
  let k: Kit;
  let gated: ReturnType<typeof buildApp>;
  beforeAll(async () => {
    k = await kit({ poolMax: 8 });
    gated = buildApp({ config: { ...k.suite.config, INVITATION_REQUIRED: true }, pool: k.suite.pool, redisPrefix: k.suite.redisPrefix,
      media: idleMedia, log: () => undefined });
    await gated.ready();
  });
  afterAll(async () => { await gated?.close(); await k?.close(); });

  const remove = async (who: Person) => expect((await k.people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
  const known = async (who: Person) => {
    const installId = randomUUID();
    await k.sql("UPDATE accounts SET install_hash = $2 WHERE id = $1", [who.accountId, createHash("sha256").update(installId).digest("hex")]);
    return installId;
  };
  let names = 0;
  const register = async (app: ReturnType<typeof buildApp>, installId: string, code?: string, handle = `again_${++names}`) => {
    const reply = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId, handle, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true }, headers: code ? { "invitation-code": code } : {} });
    const asked = Object.keys(reply.headers).filter((name) => /existing|close|account/i.test(name));
    return { code: reply.statusCode, said: reply.statusCode === 201 ? "" : reply.body, asked, person: reply.statusCode === 201 ? reply.json<Person>() : undefined };
  };

  it("registers again only as the rules say", async () => {
    const seen: Record<string, unknown> = {};
    const used = async () => {
      const [who, other] = await k.two();
      await k.people.enabled(who, other);
      return { who, phone: await known(who) };
    };
    const code = () => createInvitation(k.suite.pool, 3_600);
    const left = async (value: string) => (await k.sql("SELECT 1 FROM invitations WHERE code_hash = $1", [createHash("sha256").update(value).digest("hex")])).length;

    const a = await used();
    const before = await register(gated, a.phone);
    await remove(a.who);
    const spare = await code();
    seen.active = { "asks before": [before.code, before.asked], "no code": await register(gated, a.phone),
      "wrong code": (await register(gated, a.phone, "0000000000000000")).said,
      "old handle": (await register(gated, a.phone, spare, a.who.handle)).code, "code kept": await left(spare) };
    const again = await register(gated, a.phone, spare);
    seen["active, with code"] = { code: again.code, asked: again.asked, "code left": await left(spare),
      friends: (await k.people.send("GET", "/v1/friendships", again.person)).body,
      line: (await k.sql("SELECT (SELECT line_id FROM accounts WHERE id = $1) = (SELECT line_id FROM accounts WHERE id = $2) AS same", [a.who.accountId, again.person!.accountId]))[0].same };

    for (const status of ["suspended", "banned"] as const) {
      const b = await used();
      await (status === "suspended" ? suspend(k.services, "s1", b.who.accountId, RULES) : ban(k.services, "s1", b.who.accountId, { reason: "rules" }));
      await remove(b.who);
      const value = await code();
      const refused = await register(gated, b.phone, value);
      const kept = await left(value);
      const lifted = await lift(k.services, "s1", b.who.accountId);
      const after = await register(gated, b.phone);
      const last = await register(gated, b.phone, value);
      seen[status] = { refused: [refused.code, refused.said, refused.asked], "code kept": kept, lifted, "after a lift, no code": after.said,
        "with code": [last.code, last.asked] };
    }
    // A suspension with an end: what the phone meets when the end is over.
    const c = await used();
    await suspend(k.services, "s1", c.who.accountId, { reason: "rules", until: new Date(Date.now() + 700) });
    await remove(c.who);
    await delay(900);
    seen["suspended, end is over"] = (await register(gated, c.phone, await code())).said;

    // Three used accounts by replacement, and the fourth after a deletion.
    const d = await used();
    await remove(d.who);
    const codes = [];
    for (let n = 0; n < 5; n++) {
      const one = await register(k.app, d.phone);
      codes.push(one.code);
      if (!one.person) break;
      await k.sql("UPDATE accounts SET profile_set = true WHERE id = $1", [one.person.accountId]);
      await remove(one.person);
    }
    seen["used, deleted, five times"] = codes;
    process.stderr.write(`PHONE ${JSON.stringify(seen, null, 1)}\n`);
  });

  it("keeps the reports, their evidence and what staff may do", async () => {
    const [who, other] = await k.two();
    const friendshipId = await k.people.enabled(who, other);
    const said = async (by: Person, text: string) => (await k.people.send("POST", `/v1/friendships/${friendshipId}/messages`, by, { friendshipId, text })).json<{ id: string }>().id;
    const [mine, theirs] = [await said(who, "the rude one"), await said(other, "their rude one")];
    const report = async (by: Person, about: Person, messageId: string) => {
      const reply = await k.people.send("POST", "/v1/reports", by, { targetAccountId: about.accountId, context: "chat", category: "harassment", messageId });
      expect(reply.statusCode).toBeLessThan(300);
    };
    await report(other, who, mine);
    await report(who, other, theirs);
    const rows = () => k.sql("SELECT * FROM reports WHERE $1 IN (reporter, target) ORDER BY id", [who.accountId]);
    const before = await rows();
    expect(before.length).toBe(2);
    await preserve(k.services, "s1", before[0].id);
    const kept = await rows();
    await remove(who);
    expect(await rows()).toEqual(kept);
    expect(kept.map((row) => row.evidence_text).sort()).toEqual(["the rude one", "their rude one"]);
    const seen = {
      preserve: await preserve(k.services, "s1", before[1].id), "preserve again": await preserve(k.services, "s1", before[0].id),
      suspend: await suspend(k.services, "s1", who.accountId, RULES), ban: await ban(k.services, "s1", who.accountId, { reason: "rules" }),
      lift: await lift(k.services, "s1", who.accountId),
      "a report afterwards": (await k.people.send("POST", "/v1/reports", other, { targetAccountId: who.accountId, context: "chat", category: "harassment", messageId: mine })).statusCode,
    };
    // Suspended and deleted: staff may still ban, and suspend anew.
    const [bad] = await k.two();
    await suspend(k.services, "s1", bad.accountId, RULES);
    await remove(bad);
    const later = { ban: await ban(k.services, "s1", bad.accountId, { reason: "rules" }), lift: await lift(k.services, "s1", bad.accountId),
      row: await k.sql("SELECT status, status_reason, suspended_until, install_hash FROM accounts WHERE id = $1", [bad.accountId]),
      log: await k.sql("SELECT action, reason FROM staff_log WHERE account_id = $1 ORDER BY n", [bad.accountId]) };
    process.stderr.write(`STAFF ${JSON.stringify({ seen, later })}\n`);
    expect(await k.sql("SELECT id, retain_until FROM reports WHERE preserved AND id = $1", [before[1].id])).toHaveLength(1);
  });

  it("logs the route and nothing about the person", async () => {
    const call = await k.people.friendCall("accepted");
    await k.people.askFriend(await k.people.person(), call.caller);
    k.logs.length = 0;
    await remove(call.caller);
    await remove(call.caller);
    await k.people.send("DELETE", "/v1/account");
    await delay(1_500);
    process.stderr.write(`LOGS ${k.logs.join("\n")}\n`);
    const [{ lock_seq: seq }] = await k.sql("SELECT lock_seq FROM accounts WHERE id = $1", [call.caller.accountId]);
    for (const secret of [call.caller.accountId, call.callee.accountId, call.caller.handle, call.caller.sessionToken, call.id, String(seq),
      createHash("sha256").update(call.caller.sessionToken).digest("hex")]) expect(k.logs.join("\n")).not.toContain(secret);
  });
});
