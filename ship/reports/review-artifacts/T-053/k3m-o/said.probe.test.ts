// Sentences: my candidates 2 and 4, the wider cause of 435, and what stands beside a fresh page.
import { afterEach, beforeEach, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { kit, say, type Kit } from "./old/m/s/kit.js";

let k: Kit;
beforeEach(async () => { k = await kit(); });
afterEach(async () => { await k?.close(); });
const act = (staff = "s1") => decisionsOn(k.command, staff);
const pages = (out: string[]) => out.join("\n").split("<clear>").filter(Boolean);
// A pool that does something before its nth connection after `arm`.
function before(nth: number, run: () => Promise<unknown>) {
  const state = { n: -1 };
  return { arm: () => { state.n = 0; }, pool: { connect: async () => {
    if (state.n >= 0 && ++state.n === nth) await run();
    return k.command.connect();
  } } as never };
}

it("2 a lift that was done, then one's own line", async () => {
  const [me, other] = [await k.people.person(), await k.people.person()];
  await act("s2").ban(me.accountId, "rules");
  await act("s2").ban(other.accountId, "rules");
  const shown = await k.sql("SELECT id FROM accounts WHERE status = 'banned' ORDER BY lower(handle), id");
  const at = String(shown.findIndex((row) => row.id === other.accountId) + 1);
  const out = await k.stand(["2", at, "lift", "1", "", "", "b", "", "q"], { account: me.accountId });
  const said = pages(out).map((page) => page.split("\n").filter((line) => /No decision about it is made here|Done\./.test(line)));
  say("2", said);
  expect(said.every((page) => page.filter((line) => line.startsWith("That is") || line.startsWith("No decision")).length < 2)).toBe(true);
});

it.each([2, 3])("435 wider: a person's state beside the fresh page (lifted before connection %s)", async (nth) => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const race = before(nth, () => act("s3").lift(b.accountId));
  const out = await k.stand(["1", "1", "s", "1", async () => {
    expect((await act("s2").suspend(b.accountId, "spam")).answer).toBe("done"); race.arm(); return "suspend";
  }, "b", "b", "q"], { pool: race.pool });
  const page = pages(out).filter((one) => one.includes("Now: ")).at(-1)!;
  say(`435 person ${nth}`, page.split("\n").filter((line) => /^Now: |Now the person|meanwhile/.test(line)));
  expect(/Now the person is suspended/.test(page) && /^Now: active/m.test(page)).toBe(false);
});

it("435 wider: a report's state beside the fresh page", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const race = before(3, () => act("s2").preserve(id));
  const out = await k.stand(["1", "1", "c", "1", "Why.", async () => {
    race.arm(); return "close";
  }, "b", "b", "q"], { pool: race.pool, act: { close: async () => ({ answer: "unsure" }) } });
  const page = pages(out).filter((one) => one.includes("Now: ")).at(-1)!;
  say("435 report", page.split("\n").filter((line) => /^Report:|Now the report|not known/.test(line)));
});

it("435 wider: the list of what is in force beside the sentence", async () => {
  const b = await k.people.person();
  await act("s2").ban(b.accountId, "rules");
  const race = before(3, () => act("s3").lift(b.accountId));
  const out = await k.stand(["2", "1", async () => {
    await act("s2").lift(b.accountId); await act("s2").ban(b.accountId, "spam"); race.arm(); return "lift";
  }, "b", "q"], { pool: race.pool });
  const page = pages(out).filter((one) => one.includes("In force now")).at(-1)!;
  say("435 list", page.split("\n").slice(0, 8));
});

it("4 after an unknown closing, 3 and then Ctrl-C: the states main.ts gets", async () => {
  const b = await k.people.person();
  const { runMenu } = await import("@src/staff/menu.js");
  const states: string[] = [];
  const answers = ["4", b.handle, "close", "3"];
  await expect(runMenu({ pool: k.command, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: { ...act(), closeAccount: async () => ({ answer: "unsure" }) }, onDecision: (state) => { states.push(state); },
    terminal: { width: () => 80, print: () => undefined, clear: () => undefined,
      ask: async () => { const next = answers.shift(); if (next === undefined) throw new Error("left"); return next; } } })).rejects.toThrow("left");
  say("4", states);
});
