// What the screen says is true, through the real menu over a real database. Facts are printed; `expect` holds what must be true.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";

import { runMenu } from "@src/staff/menu.js";
import { decisionsOn, type Decisions, type DecisionProgress } from "@src/staff/decisions.js";

import { kit, say, type Kit, type Person, type Typed } from "../r2/kit.js";

let k: Kit;
beforeEach(async () => { k = await kit(); }, 60_000);
afterEach(async () => { await k?.close(); }, 60_000);
const people = async (n: number) => await Promise.all(Array.from({ length: n }, () => k.people.person())) as [Person, Person, Person];
const put = (who: Person, bio: string | null) => k.people.send("PUT", "/v1/me/profile", who, { interests: ["music"], languages: ["en"], bio });
const FIXED = /^(Protection off|1 open reports|> \[|<clear>|$)/;
const status = async (id: string) => (await k.row(id)).status;

interface Options { pool?: Pool; act?: Partial<Decisions>; required?: boolean; interrupted?: () => boolean; account?: string }
// Each screen as one entry: what stands between two clearings.
async function screens(answers: Typed[], { pool = k.command, act, required, interrupted, account }: Options = {}) {
  const printed: string[] = [];
  const states: DecisionProgress[] = [];
  await runMenu({ pool, reader: { staff: "s1", ...account && { account } }, retentionDays: 30, adultsOnly: false,
    act: { ...decisionsOn(pool, "s1"), ...act },
    ...required !== undefined && { invitationRequired: required }, ...interrupted && { isInterrupted: interrupted },
    onDecision: (state) => { states.push(state); },
    terminal: { width: () => 80, print: (out) => { printed.push(...out); }, clear: () => { printed.push("<clear>"); },
      ask: async (prompt) => {
        const next = answers.shift();
        if (next === undefined) throw new Error(`asked once more: ${prompt}\n${printed.join("\n")}`);
        const answer = typeof next === "string" ? next : await next();
        printed.push(`${prompt}[${answer}]`);
        return answer;
      } } });
  if (answers.length) throw new Error(`answers left ${answers.length}\n${printed.join("\n")}`);
  const all = printed.join("\n").split("<clear>").map((one) => one.split("\n").filter((line) => !FIXED.test(line)));
  return { all, menus: printed.join("\n").split("<clear>").filter((one) => one.includes("q leave"))
    .map((one) => one.split("\n").filter((line) => !FIXED.test(line)).join(" ")), printed, states };
}

// A pool that goes away once `after` was committed; "ack": the answer to that COMMIT is lost too.
function losing(after: string, mode: "done" | "ack" | "rollback") {
  const state = { down: false };
  const pool = { connect: async () => {
    if (state.down) throw new Error("offline");
    const c = await k.command.connect();
    let wrote = false;
    return Object.create(c, { release: { value: (...x: unknown[]) => (c.release as (...y: unknown[]) => void)(...x) },
      query: { writable: true, configurable: true, value: async (raw: unknown, ...x: unknown[]) => {
        const config = raw as { text?: string; values?: unknown[] };
        const q: unknown = typeof raw === "string" ? raw : config.text;
        if (typeof raw !== "string" && x.length === 0 && config.values) x = [config.values];
        const run = (c.query as unknown as (...y: unknown[]) => Promise<unknown>).bind(c);
        if (wrote && q === "COMMIT" && mode === "rollback") { state.down = true; await run("ROLLBACK"); throw new Error("lost"); }
        const got = await run(q, ...x).catch((error: unknown) => { say("STATEMENT FAILED", [String(q).slice(0, 200), String(error)]); throw error; });
        if (typeof q === "string" && q.includes(after)) wrote = true;
        if (wrote && q === "COMMIT") { state.down = true; if (mode === "ack") throw new Error("lost"); }
        return got;
      } } });
  } } as unknown as Pool;
  return { pool, state };
}

describe("1. who closed the account (678)", () => {
  const closedLine = (printed: string[]) => printed.find((line) => line.startsWith("Closed:"));
  it("closed by us because the phone was lost, the code could not be made: what does the way back say", async () => {
    const [person] = await people(1);
    const real = decisionsOn(k.command, "s1");
    const first = await screens(["4", person.handle, "close", "q"], { act: { invite: async () => ({ answer: "busy" }) } });
    const second = await screens(["4", person.handle, "no", "q"], { act: real });
    say("BY US", { first: first.menus.at(-1), second: closedLine(second.printed) });
    expect(await status(person.accountId)).toBe("closed");
    expect((await k.lines()).filter((l) => l.account_id === person.accountId).map((l) => l.action)).toEqual(["close_account"]);
    expect.soft(closedLine(second.printed)).not.toContain("by the person");
  });
  it("closed by the person", async () => {
    const [person] = await people(1);
    await k.remove(person);
    const printed = (await screens(["4", person.handle, "no", "q"])).printed;
    say("BY PERSON", closedLine(printed));
    expect(closedLine(printed)).toContain("by the person");
  });
  it("a report about somebody whose account we closed", async () => {
    const [a, b] = await people(2);
    await put(b, "Words of mine");
    await k.report(a, b);
    await screens(["4", b.handle, "close", "", "q"]);
    const { printed } = await screens(["1", "1", "b", "b", "q"]);
    say("REPORT AFTER OUR CLOSING", printed.filter((l) => /deleted this account|close_account|This account is closed/.test(l)));
    expect(printed.join("\n")).not.toContain("The person has deleted this account.");
  });
  it("a second reader closes while the first reads the screen", async () => {
    const [person] = await people(1);
    const { menus } = await screens(["4", person.handle, async () => {
      expect((await decisionsOn(k.command, "s2").closeAccount(person.accountId)).answer).toBe("done"); return "close";
    }, "q"]);
    say("SECOND READER CLOSED", menus.at(-1));
    expect(menus.at(-1)).not.toContain("The person has deleted");
  });
});

describe("2. the last decision survives failed readings, in every menu (573, 676)", () => {
  const WAYS: Record<string, { keys: (b: Person) => Typed[]; wrote: string }> = {
    suspend: { keys: () => ["1", "1", "s", "1", "suspend"], wrote: "UPDATE accounts SET status" },
    ban: { keys: () => ["1", "1", "x", "1", "ban"], wrote: "UPDATE accounts SET status" },
    preserve: { keys: () => ["1", "1", "p", "preserve"], wrote: "UPDATE reports SET preserved" },
    close: { keys: () => ["1", "1", "c", "1", "Checked.", "close"], wrote: "UPDATE reports SET closed_at" },
    empty: { keys: () => ["1", "1", "e", "empty"], wrote: "UPDATE accounts SET bio" },
    lift: { keys: () => ["2", "1", "lift"], wrote: "UPDATE accounts SET status" },
    lost: { keys: (b) => ["4", b.handle, "close"], wrote: "INTO account_erasures" },
  };
  for (const way of Object.keys(WAYS)) for (const mode of ["done", "ack", "rollback"] as const) it(`${way}, ${mode}`, async () => {
    const [a, b] = await people(2);
    await put(b, "Words of mine");
    await k.report(a, b);
    if (way === "lift") await decisionsOn(k.command, "s9").ban(b.accountId, "rules");
    const { pool, state } = losing(WAYS[way]!.wrote, mode);
    const { menus, states } = await screens([...WAYS[way]!.keys(b), "1", "2", "1", async () => { state.down = false; return "q"; }],
      { pool, act: decisionsOn(pool, "s1") });
    say("OUTAGE", `${way} ${mode} | ${states.at(-1)} | ${menus.join(" || ")}`);
    expect(state.down).toBe(false);
    const known = way === "lost" ? /closed/i : mode === "done" ? /Done\.|Closed\./ : /not known/;
    // The first menu after the decision, and the three after the failed readings.
    expect.soft(menus.at(-4)).toMatch(known);
    for (const at of [-3, -2, -1]) expect.soft(menus.at(at), `menu ${at}`).toMatch(known);
    expect.soft(menus.at(-1)!.match(/Done\./g)?.length ?? 0).toBeLessThan(2);
  });
  it("lift that worked, readings work: how often the sentence stands there", async () => {
    const [b] = await people(1);
    await decisionsOn(k.command, "s9").ban(b.accountId, "rules");
    const { all } = await screens(["2", "1", "lift", "b", "q"]);
    say("LIFT DONE", all.at(-2));
    expect(all.at(-2)!.filter((line) => line === "Done.")).toHaveLength(1);
  });
  it("after a decision that was done, another report that is gone, or about the reader", async () => {
    const [a, b, c] = await people(3);
    const [first, second] = [await k.report(a, b), await k.report(c, a)];
    expect(first && second).toBeTruthy();
    const { all } = await screens(["1", "1", "p", "preserve", "b", async () => {
      await k.sql("DELETE FROM reports WHERE id = $1", [second]); return "2";
    }, "b", "q"]);
    say("LATER REPORT GONE", all.at(-2)?.slice(0, 2));
    expect(all.at(-2)!.join(" ")).toContain("That report is not there any more.");
  });
});

describe("3. a code nobody saw", () => {
  it("Ctrl-C while the linked code is being made: what is known afterwards", async () => {
    const [b] = await people(1);
    let left = false;
    const real = decisionsOn(k.command, "s1");
    const { states, menus, printed } = await screens(["4", b.handle, "close", "", "q"], { interrupted: () => left,
      act: { invite: async (after, days) => { left = true; return real.invite(after, days); } } });
    const codes = (await k.sql("SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", [b.accountId]))[0].n;
    say("CODE UNSEEN", { states, menus, codes, printedCode: printed.some((l) => l.startsWith("Invitation code (")) });
  });
});

describe("4. what is said after a refused `empty`", () => {
  it("another account of the same phone with the same text", async () => {
    const [a, b] = await people(2);
    await put(b, "The same text");
    await k.report(a, b);
    let next: Person | undefined;
    const { all } = await screens(["1", "1", "e", async () => {
      next = await k.reinstall(b, `y${b.handle}`); await put(next, "The same text"); return "empty";
    }, "b", "b", "q"]);
    const said = all.at(-3)!.filter((l) => /meanwhile|^Now the|newer account|^Bio now|^│ The same/.test(l));
    say("EMPTY REFUSED", said);
    expect((await k.sql("SELECT bio FROM accounts WHERE id = $1", [next!.accountId]))[0].bio).toBe("The same text");
    expect(said).not.toContain("Now the bio has other text.");
  });
  it("another account with the same text between the report and `e`", async () => {
    const [a, b] = await people(2);
    await put(b, "The same text");
    await k.report(a, b);
    const { printed } = await screens(["1", "1", async () => {
      const next = await k.reinstall(b, `y${b.handle}`); await put(next, "The same text"); return "e";
    }, "no", "b", "b", "q"]);
    const from = printed.findIndex((line) => line.startsWith("Empty the bio"));
    say("EMPTY, ANOTHER ACCOUNT BEFORE THE QUESTION", from === -1 ? "refused" : printed.slice(from, from + 8));
  });
});

describe("5. lost phone, the other cases", () => {
  it("setting off, own account, interrupted before the code, refused code", async () => {
    const [a, b, c] = await people(3);
    const off = await screens(["4", "3", "yes", "q"], { required: false });
    say("OFF", off.menus);
    const own = await screens(["4", a.handle, "q"], { account: a.accountId });
    say("OWN", own.menus);
    const cut = await screens(["4", b.handle, "close", "q"], { interrupted: () => true });
    say("CUT", [cut.menus, cut.states]);
    expect((await k.sql("SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", [b.accountId]))[0].n).toBe(0);
    const words = [];
    for (const answer of ["barred", "still_living", "not_found", "busy", "not_stored", "unsure"] as const) {
      await k.sql("SELECT 1");
      const [p] = await people(1);
      const s = await screens(["4", p.handle, "close", "q"], { act: { invite: async () => ({ answer }) } });
      words.push([answer, s.menus.at(-1), s.states.at(-1)]);
    }
    say("CODE REFUSED AFTER CLOSING", words);
    const plain = [];
    for (const answer of ["busy", "not_stored", "unsure"] as const) {
      const s = await screens(["3", "no", "new", "q"], { act: { invite: async () => ({ answer }) } });
      plain.push([answer, s.menus.at(-1), s.states.at(-1)]);
    }
    say("PLAIN CODE REFUSED", plain);
    const closing = [];
    for (const answer of ["already", "barred", "not_found", "busy", "not_stored", "unsure"] as const) {
      const s = await screens(["4", c.handle, "close", "q"], { act: { closeAccount: async () => ({ answer }) } });
      closing.push([answer, s.menus.at(-1), s.states.at(-1)]);
    }
    say("CLOSING REFUSED", closing);
    expect(await status(c.accountId)).toBe("active");
  });
  it("no log line, no answer; and what the lines are", async () => {
    const [a] = await people(1);
    const pool = { connect: async () => {
      const c = await k.command.connect();
      return Object.create(c, { release: { value: (...x: unknown[]) => (c.release as (...y: unknown[]) => void)(...x) },
        query: { value: async (q: unknown, ...x: unknown[]) => {
          if (typeof q === "string" && q.includes("INSERT INTO staff_log")) throw new Error("log full");
          return (c.query as unknown as (...y: unknown[]) => Promise<unknown>).call(c, q, ...x);
        } } });
    } } as unknown as Pool;
    const { printed, menus } = await screens(["4", a.handle, "4", "nobody_here", "1", "2", "q"], { pool });
    say("NO LOG", menus);
    expect(printed.join("\n")).not.toContain(`│ ${a.handle}`);
    expect(menus.slice(1).every((one) => one.includes("could not be read"))).toBe(true);
  });
  it("a suspended or banned person whose older account is typed gets no code; codes made before the bar are refused", async () => {
    const [old] = await people(1);
    const next = await k.reinstall(old, `n${old.handle}`);
    await decisionsOn(k.command, "s1").ban(next.accountId, "rules");
    const typed = await screens(["4", old.handle, "4", next.handle, "q"]);
    say("BARRED", typed.menus);
    expect((await decisionsOn(k.command, "s1").invite(old.accountId)).answer).toBe("barred");
    expect((await decisionsOn(k.command, "s1").closeAccount(next.accountId)).answer).toBe("barred");
  });
});
