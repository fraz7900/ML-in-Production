// Round 2, fresh Opus: K3e, K3f, K3g and T-055 b2, what the builders' tests and the probes of round 1 do not ask.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ban, emptyBio, lift, suspend } from "@src/staff/decide.js";
import { decisionsOn } from "@src/staff/decisions.js";
import { inForce, readAccountConfirm } from "@src/staff/read.js";
import { inForceScreen } from "@src/staff/screens.js";
import type { Person } from "@src/test-call-ends.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => {
  await k.empty();
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach' WHERE closed_at IS NULL");
});
const people = async (n: number) => Promise.all(Array.from({ length: n }, () => k.people.person()));
const put = (by: Person, bio: string | null) => k.people.send("PUT", "/v1/me/profile", by, { interests: ["music"], languages: ["en"], bio });
const bioOf = async (of: { accountId: string }) => (await k.sql("SELECT bio FROM accounts WHERE id = $1", [of.accountId]))[0].bio as string;
const after = (printed: string[], word: string) => printed.slice(printed.findIndex((line) => line.startsWith(`Type ${word}`)) + 1);

describe("K3f, K3g", () => {
  it("548: what is said after `changed`", async () => {
    const [a, b] = await people(2);
    const id = await k.report(a, b);
    const closed = await k.stand(["1", "1", "p", async () => {
      await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's2', outcome = 'passed_on' WHERE id = $1", [id]); return "preserve";
    }, "b", "b", "q"]);
    say("548 preserve, closed meanwhile", after(closed, "preserve").filter((line) => /meanwhile|^Now the|Closed by/.test(line)));
    const [c, d] = await people(2);
    await suspend(k.services, "s1", d.accountId, RULES);
    await k.report(c, d);
    const reason = await k.stand(["1", "1", "x", "1", async () => {
      await suspend(k.services, "s2", d.accountId, { ...RULES, reason: "spam" }); return "ban";
    }, "b", "b", "q"]);
    say("548 ban, other reason meanwhile", after(reason, "ban").filter((line) => /meanwhile|^Now/.test(line)));
    const [e] = await people(1);
    await ban(k.services, "s1", e.accountId, { reason: "rules" });
    const other = await k.stand(["2", "2", async () => {
      await lift(k.services, "s2", e.accountId); await ban(k.services, "s2", e.accountId, { reason: "rules" }); return "lift";
    }, "b", "q"]).catch((error: Error) => [error.message.slice(0, 1500)]);
    say("548 lift, a new ban meanwhile", other.filter((line) => /meanwhile|^Now the/.test(line)));
  });

  it("550: a decision on a bio begins anew too", async () => {
    const [a, b] = await people(2);
    await put(b, "Call me at the old place");
    await k.report(a, b);
    const states: string[] = [];
    const { runMenu } = await import("@src/staff/menu.js");
    const answers = ["1", "1", "p", "preserve", "e", "no", "b", "b", "q"];
    let atEmpty: string | undefined;
    await runMenu({ pool: k.command, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, act: decisionsOn(k.command, "s1"),
      onDecision: (state: string) => { states.push(state); },
      terminal: { width: () => 80, print: () => undefined, clear: () => undefined, ask: async (prompt: string) => {
        if (prompt.startsWith("Type empty")) atEmpty = states.at(-1);
        return answers.shift()!;
      } } } as never);
    say("550 state while `empty` is asked", { atEmpty, states });
    expect(atEmpty).toBe("idle");
  });

  it("576: a bar from before the log, an expired one, one after a lift: a lift is not refused for ever", async () => {
    const [b, c, d] = await people(3);
    await k.sql("UPDATE accounts SET status = 'banned', status_reason = NULL WHERE id = $1", [b.accountId]);
    const first = await k.stand(["2", "1", "lift", "b", "q"]);
    expect((await k.row(b.accountId)).status).toBe("active");
    await suspend(k.services, "s1", c.accountId, { reason: "rules", until: new Date(Date.now() + 1_500) });
    await new Promise((resolve) => setTimeout(resolve, 1_800));
    const second = await k.stand(["2", "1", "lift", "b", "q"]);
    const row = await k.row(c.accountId);
    // Logged ban, lifted, then a bar by SQL without a line: the number is that of the old ban.
    await ban(k.services, "s1", d.accountId, { reason: "rules" });
    await lift(k.services, "s1", d.accountId);
    await k.sql("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [d.accountId]);
    const third = await k.stand(["2", row.status === "active" ? "1" : "2", "lift", "b", "q"]).catch((error: Error) => [error.message.slice(0, 900)]);
    say("576 LIFTS", [first, second, third].map((lines) => lines.filter((line) => /^Done|Nothing|meanwhile/.test(line))));
    say("576 ROWS", [row, await k.row(d.accountId)]);
    expect((await k.row(d.accountId)).status).toBe("active");
  });

  it("574: the one statement of `in force` says of everybody what the readings one by one say", async () => {
    const all = await people(6);
    const [a, b, c, d, e, f] = all as [Person, Person, Person, Person, Person, Person];
    await k.report(a, b); await k.report(c, b); await k.people.block(a, b);
    await k.report(a, c);
    const a2 = await k.reinstall(a, `x${a.handle}`);
    await k.people.block(a2, c);
    await k.report(d, e);
    const e2 = await k.reinstall(e, `x${e.handle}`);
    await k.report(d, e2);
    for (const one of [b, c, e2, f]) await suspend(k.services, "s1", one.accountId, RULES);
    await k.remove(f);
    const shown = await inForce(k.command, { staff: "s1" });
    if (shown.answer !== "shown") throw new Error(shown.answer);
    const rows = [];
    for (const line of shown.view.list) {
      const one = await readAccountConfirm(k.command, { staff: "s1" }, line.accountId);
      if (one.answer !== "shown") throw new Error(one.answer);
      rows.push({ reports: line.reports, blocked: line.reporterBlocked, alone: one.view.reporterBlocked, deleted: line.deletedByPerson });
      expect.soft(line.reporterBlocked).toBe(one.view.reporterBlocked);
      expect.soft(line.deletedByPerson).toBe(one.view.deletedByPerson);
    }
    say("574 ROWS", { total: shown.view.total, rows });
    expect(shown.view.total).toBe(4);
    const past = await inForce(k.command, { staff: "s1" }, 7);
    expect(past).toMatchObject({ answer: "shown", view: { total: 4, list: [] } });
    const own = await inForce(k.command, { staff: "s1", account: b.accountId });
    say("574 OWN", own.answer === "shown" && own.view.list.map((line) => [line.own, line.reports, line.reporterBlocked]));
  });

  it("574: the total of an empty page comes from a later statement", async () => {
    const [a] = await people(1);
    let hits = 0;
    const pool = { connect: async () => {
      const c = await k.command.connect();
      return Object.create(c, { release: { value: (...args: unknown[]) => (c.release as (...x: unknown[]) => void)(...args) },
        query: { value: async (q: string, ...args: unknown[]) => {
          const got = await (c.query as unknown as (...x: unknown[]) => Promise<unknown>).call(c, q, ...args);
          if (typeof q === "string" && q.includes("WITH barred") && hits++ === 0) await suspend(k.services, "s2", a!.accountId, RULES);
          return got;
        } } });
    } };
    const shown = await inForce(pool as never, { staff: "s1" });
    if (shown.answer !== "shown") throw new Error(shown.answer);
    say("574 EMPTY PAGE", { hits, total: shown.view.total, list: shown.view.list.length, screen: inForceScreen(shown.view, 80) });
    expect(hits).toBe(1);
    expect(shown.view.total).toBe(shown.view.list.length);
  });

  it("574: many readings while another reader bars and lifts: never a contradiction", async () => {
    const all = await people(4);
    let stop = false;
    const noise = (async () => { while (!stop) for (const one of all) {
      await suspend(k.services, "s2", one.accountId, RULES); await lift(k.services, "s2", one.accountId);
    } })();
    const seen = new Set<string>();
    let wrong = 0, active = 0, empty = 0;
    for (let i = 0; i < 60; i++) {
      const shown = await inForce(k.command, { staff: "s1" });
      if (shown.answer !== "shown") { seen.add(shown.answer); continue; }
      seen.add(String(shown.view.total));
      if (shown.view.list.some((line) => line.status === "active")) active++;
      if (shown.view.total !== shown.view.list.length) { wrong++; if (shown.view.list.length === 0) empty++; }
    }
    stop = true;
    await noise;
    say("574 NOISE", { seen: [...seen].sort(), wrong, active, empty });
    expect(wrong).toBe(0);
  });
});

describe("K3e", () => {
  it("556: twelve reports; closed, deleted and added on the way; each one is seen", async () => {
    const [a, b] = await people(2);
    const ids: string[] = [];
    for (let i = 1; i <= 12; i++) ids.push(await k.report(a, b, { text: `words number ${i} end` }));
    const shut = (id: string) => k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's2', outcome = 'passed_on' WHERE id = $1", [id]);
    const printed = await k.stand(["1", "1", "m", "c", "1", "Checked.", "close",
      "m", "m", async () => { await shut(ids[7]!); return "m"; },
      async () => { await k.report(a, b, { text: "words number 13 end" }); return "m"; },
      async () => { await k.sql("DELETE FROM reports WHERE id = $1", [ids[9]]); return "m"; },
      ...Array<string>(12).fill("m"), "b", "b", "q"]);
    const text = printed.join("\n");
    const missing = Array.from({ length: 13 }, (_, i) => i + 1).filter((i) => !text.includes(`words number ${i} end`));
    say("556 TWELVE", { missing, positions: printed.map((line) => /\((\d+ of \d+)\)$/.exec(line)?.[1]).filter(Boolean) });
    expect(missing.filter((i) => ![8, 10].includes(i))).toEqual([]);
  });

  it("465: the window becomes narrow while the word is asked", async () => {
    const [a, b] = await people(2);
    await k.report(a, b);
    let width = 80;
    const printed: string[] = [];
    const answers: (string | (() => string))[] = ["1", "1", "s", "1", () => { width = 18; return "suspend"; }, "b", "b", "q"];
    const { runMenu } = await import("@src/staff/menu.js");
    await runMenu({ pool: k.command, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, act: decisionsOn(k.command, "s1"),
      terminal: { width: () => width, clear: () => undefined, print: (lines: string[]) => { printed.push(...lines); },
        ask: async (prompt: string) => { printed.push(prompt); const next = answers.shift()!; return typeof next === "string" ? next : next(); } } } as never);
    say("465 NARROW AT THE WORD", { status: (await k.row(b.accountId)).status, last: printed.slice(-9) });
  });
});

describe("b2", () => {
  const WORDS = "Unmistakable words of mine";
  async function reported(bio = WORDS) {
    const [a, b] = await people(2) as [Person, Person];
    expect((await put(b, bio)).statusCode).toBe(200);
    const id = await k.report(a, b);
    return { a, b, id };
  }
  it("empties what was seen, keeps the copy, one line without the text", async () => {
    const { b, id } = await reported();
    const printed = await k.stand(["1", "1", "e", "empty", "b", "b", "q"]);
    const kept = await k.sql("SELECT bio FROM reports WHERE id = $1", [id]);
    const log = JSON.stringify(await k.sql("SELECT * FROM staff_log"));
    say("B2 DONE", after(printed, "empty").filter((line) => /Done|Bio|bio/.test(line)));
    expect([await bioOf(b), kept[0].bio, log.includes(WORDS)]).toEqual(["", WORDS, false]);
    expect((await k.decided()).filter((line) => line.includes("empty_bio"))).toHaveLength(1);
  });
  it("what changes while the word is asked", async () => {
    const changes: Record<string, (b: Person) => Promise<unknown>> = {
      "another text": (b) => put(b, "Something else now"),
      "emptied by the person": (b) => put(b, null),
      "deleted": (b) => k.remove(b),
      "suspended": (b) => suspend(k.services, "s2", b.accountId, RULES),
      "banned": (b) => ban(k.services, "s2", b.accountId, { reason: "rules" }),
      "suspended, then deleted": async (b) => { await suspend(k.services, "s2", b.accountId, RULES); await k.remove(b); },
      "registered anew, same text": async (b) => { const next = await k.reinstall(b, `y${b.handle}`); await put(next, WORDS); },
      "registered anew, no text": (b) => k.reinstall(b, `z${b.handle}`),
      "another reader": (b) => emptyBio(k.services, "s2", b.accountId, WORDS),
    };
    for (const [name, change] of Object.entries(changes)) {
      await k.empty();
      const { b } = await reported();
      const count = async () => (await k.decided()).filter((line) => line === "s1 empty_bio").length;
      const before = await count();
      const printed = await k.stand(["1", "1", "e", async () => { await change(b); return "empty"; }, "b", "b", "q"])
        .catch((error: Error) => [error.message.slice(0, 1200)]);
      const said = after(printed, "empty");
      say("B2 CHANGED", [name, said.slice(0, 80).filter((line) => /Nothing|Done|^Now the|newer account|^Bio now/.test(line)), { logged: await count() - before, bio: await bioOf(b) }]);
    }
  });
  it("two readers at the same moment, and a write of the person at the same moment", async () => {
    const seen: string[] = [];
    for (let round = 0; round < 15; round++) {
      const [b] = await people(1) as [Person];
      await put(b, WORDS);
      const before = (await k.decided()).filter((line) => line.includes("empty_bio")).length;
      const [one, two] = await Promise.all([emptyBio(k.services, "s1", b.accountId, WORDS), emptyBio(k.services, "s2", b.accountId, WORDS)]);
      const lines = (await k.decided()).filter((line) => line.includes("empty_bio")).length - before;
      await put(b, WORDS);
      const [mine] = await Promise.all([emptyBio(k.services, "s1", b.accountId, WORDS), put(b, "A later text")]);
      seen.push(`${[one.answer, two.answer].sort().join("+")}/${lines}; ${mine.answer} -> ${await bioOf(b)}`);
    }
    say("B2 TWO", Object.entries(Object.groupBy(seen, (one) => one)).map(([one, all]) => `${all!.length}x ${one}`));
    expect(seen.every((one) => one.startsWith("already+done/1") && one.endsWith("A later text"))).toBe(true);
  });
  it("signs that move the screen, in the kept and the present bio, and before a question about a friend", async () => {
    const { a, b, id } = await reported();
    const evil = "a\u001b[2Jb\u202ec\u0007\nDone.\nNow: active\u009b1;1Hd";
    await k.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [b.accountId, evil]).catch((error: Error) => say("B2 EVIL REFUSED", error.message.slice(0, 120)));
    await k.sql("UPDATE reports SET bio = $2 WHERE id = $1", [id, evil]).catch((error: Error) => say("B2 EVIL COPY REFUSED", error.message.slice(0, 120)));
    const printed = await k.stand(["1", "1", "e", "no", "b", "b", "q"]);
    const raw = printed.join("\n");
    say("B2 EVIL", printed.slice(printed.findIndex((line) => line.startsWith("Bio")), printed.findIndex((line) => line.startsWith("Reported account made"))));
    // eslint-disable-next-line no-control-regex
    expect(/[\u001b\u0007\u009b\u202e]/.test(raw)).toBe(false);
    const [me] = await people(1) as [Person];
    await k.friends(me, a);
    await put(b, WORDS);
    const asked = await k.stand(["1", "1", "no", "b", "q"], { account: me.accountId });
    say("B2 FRIEND DECLINED", { shown: asked.join("\n").includes(WORDS), last: asked.slice(-2) });
    expect(asked.join("\n")).not.toContain(WORDS);
  });
  it("a deleted person: the copy only", async () => {
    const { b } = await reported();
    await k.remove(b);
    const printed = await k.stand(["1", "1", "b", "b", "q"]);
    say("B2 DELETED", printed.filter((line) => /[Bb]io|empty/.test(line)));
    expect(printed.join("\n")).not.toContain("e empty bio");
    expect(await emptyBio(k.services, "s1", b.accountId, WORDS)).toMatchObject({ answer: "no_living_account" });
  });
  it("the person can write a new one, and others see the emptied card without one", async () => {
    const { a, b } = await reported();
    await emptyBio(k.services, "s1", b.accountId, WORDS);
    const card = await k.people.send("GET", `/v1/profiles/${b.accountId}`, a);
    const again = await put(b, "A new one");
    expect([card.statusCode, card.body.includes(WORDS), again.statusCode, await bioOf(b)]).toEqual([200, false, 200, "A new one"]);
  });
});
