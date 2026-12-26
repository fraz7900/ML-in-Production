// 476: nobody decides on anything else than what stands on the screen. Every change, at every gap, for every act; and the
// other side: what does not matter must not hold the reader up.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ban, lift, preserve, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { kit, RULES, say, type Kit, type Typed } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => {
  await k.empty();
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach' WHERE closed_at IS NULL");
  await k.sql("TRUNCATE staff_log").catch(() => undefined);
});

type Change = (b: Person) => Promise<unknown>;
const CHANGES: Record<string, { from: "active" | "suspended" | "banned"; act: Change }[]> = {
  suspend: [
    { from: "active", act: (b) => suspend(k.services, "s2", b.accountId, { ...RULES, reason: "harassment" }) },
    { from: "active", act: (b) => suspend(k.services, "s1", b.accountId, RULES) },
    { from: "active", act: (b) => ban(k.services, "s2", b.accountId, { reason: "rules" }) },
    { from: "active", act: (b) => k.remove(b) },
    { from: "active", act: (b) => k.reinstall(b, `n_${b.handle}`) },
  ],
  ban: [
    { from: "active", act: (b) => suspend(k.services, "s2", b.accountId, RULES) },
    { from: "active", act: (b) => k.remove(b) },
    { from: "active", act: (b) => k.reinstall(b, `n_${b.handle}`) },
    { from: "suspended", act: (b) => k.remove(b) },
    { from: "suspended", act: (b) => lift(k.services, "s2", b.accountId) },
    { from: "suspended", act: (b) => suspend(k.services, "s2", b.accountId, { ...RULES, reason: "spam" }) },
    { from: "suspended", act: (b) => suspend(k.services, "s2", b.accountId, { reason: "rules", until: new Date(Date.now() + 86_400_000) }) },
  ],
  lift: [
    { from: "suspended", act: (b) => ban(k.services, "s2", b.accountId, { reason: "rules" }) },
    { from: "suspended", act: (b) => k.remove(b) },
    { from: "suspended", act: (b) => suspend(k.services, "s2", b.accountId, { ...RULES, reason: "spam" }) },
    { from: "suspended", act: (b) => suspend(k.services, "s2", b.accountId, { reason: "rules", until: new Date(Date.now() + 86_400_000) }) },
    { from: "suspended", act: (b) => lift(k.services, "s2", b.accountId) },
    { from: "banned", act: (b) => k.remove(b) },
    { from: "banned", act: async (b) => { await lift(k.services, "s2", b.accountId); await suspend(k.services, "s2", b.accountId, RULES); } },
  ],
};
const DONE = { suspend: "suspended", ban: "banned", lift: "active" } as const;

describe("a change between the confirmation and the word", () => {
  for (const word of ["suspend", "ban", "lift"] as const) {
    it.each(CHANGES[word]!.map((one, i) => [i, one] as const))(`${word} %i`, async (_i, { from, act }) => {
      const [a, b] = [await k.people.person(), await k.people.person()];
      await k.report(a, b);
      if (from !== "active") await (from === "banned" ? ban(k.services, "s1", b.accountId, { reason: "rules" }) : suspend(k.services, "s1", b.accountId, RULES));
      let before: unknown;
      let decided: string[] = [];
      const typing = async () => {
        await act(b);
        before = await k.sql("SELECT id, status, status_reason, suspended_until FROM accounts ORDER BY id");
        decided = await k.decided();
        return word;
      };
      const letter = { suspend: "s", ban: "x" } as const;
      const way: Typed[] = word === "lift" ? ["2", "1", typing, "b", "q"] : ["1", "1", letter[word], "1", typing, "b", "b", "q"];
      const printed = await k.stand(way);
      const said = printed.slice(printed.findIndex((line) => line.startsWith(`Type ${word}`)) + 1).find((line) => /Nothing was done|Done\./.test(line));
      say(`CHANGED ${word} ${from}`, [act.toString().slice(8, 90), said, printed.filter((line) => /^Now the/.test(line))]);
      expect.soft(await k.sql("SELECT id, status, status_reason, suspended_until FROM accounts ORDER BY id")).toEqual(before);
      expect.soft(await k.decided()).toEqual(decided);
      expect.soft(said).toMatch(/Nothing was done/);
      expect(printed.join("\n")).not.toContain("Done.");
    });
  }
});

it("after `changed` the same act can be done at the next try", async () => {
  const b = await k.people.person();
  await suspend(k.services, "s1", b.accountId, RULES);
  const printed = await k.stand(["2", "1", async () => { await ban(k.services, "s2", b.accountId, { reason: "spam" }); return "lift"; },
    "1", "lift", "b", "q"]);
  say("AGAIN", printed.filter((line) => /now\.|Done|changed|reason/.test(line)));
  expect((await k.row(b.accountId)).status).toBe("active");
});

it("what does not matter holds nobody up", async () => {
  const [a, b, c] = [await k.people.person(), await k.people.person(), await k.people.person()];
  const minor: [string, () => Promise<unknown>][] = [
    ["another report", () => k.report(c, b)],
    ["a block", () => k.people.block(a, b)],
    ["a new profile", () => k.people.send("PUT", "/v1/me/profile", b, { interests: ["music"], languages: ["en"] })],
    ["the reporter registers again", () => k.reinstall(a, `r_${a.handle}`)],
    ["another reader opens it", async () => k.sql("UPDATE reports SET opened_at = opened_at")],
  ];
  for (const [name, act] of minor) {
    await k.empty();
    await k.sql("DELETE FROM blocks");
    await k.rawReport(a.accountId, b.accountId);
    const printed = await k.stand(["1", "1", "s", "1", async () => { await act(); return "suspend"; }, "b", "b", "q"]);
    say("MINOR", [name, printed.find((line) => /Nothing was done|Done\./.test(line))]);
    expect.soft((await k.row(b.accountId)).status).toBe("suspended");
  }
  expect.soft(DONE.suspend).toBe("suspended");
});

it("the name on the confirmation is that of the account the decision meets", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  let anew = b;
  const printed = await k.stand(["1", "1", async () => { anew = await k.reinstall(b, `other_${b.handle}`); return "x"; }, "1", "ban", "b", "b", "q"]);
  const confirmation = printed.slice(printed.findIndex((line) => line.startsWith("Ban this person")), printed.findIndex((line) => line.startsWith("Type ban")));
  say("NAME", { old: b.handle, new: anew.handle, confirmation, banned: await k.row(anew.accountId),
    after: printed.slice(printed.findIndex((line) => line.startsWith("Type ban")) + 1).filter((line) => line.startsWith("\u2502")) });
  expect.soft((await k.row(anew.accountId)).status).toBe("banned");
  expect.soft(confirmation.join("\n")).toContain(anew.handle);
});

it("in force now: the person was lifted and registered again under another name, then suspended", async () => {
  const b = await k.people.person();
  await suspend(k.services, "s1", b.accountId, RULES);
  let anew = b;
  const printed = await k.stand(["2", async () => {
    await lift(k.services, "s2", b.accountId);
    anew = await k.reinstall(b, `later_${b.handle}`);
    await suspend(k.services, "s2", anew.accountId, RULES);
    return "1";
  }, "lift", "b", "q"]);
  const confirmation = printed.slice(printed.findIndex((line) => line.startsWith("Lift.")), printed.findIndex((line) => line.startsWith("Type lift")));
  say("NAME IN FORCE", { old: b.handle, new: anew.handle, confirmation });
  expect.soft(confirmation.join("\n")).toContain(anew.handle);
});

describe("reports", () => {
  const PLACES = ["before the confirmation", "before the word"] as const;
  const OTHERS: Record<string, (id: string) => Promise<unknown>> = {
    preserved: (id) => preserve(k.services, "s2", id),
    closed: (id) => k.sql("UPDATE reports SET closed_at = now(), closed_by = 's2', outcome = 'passed_on' WHERE id = $1", [id]),
    deleted: (id) => k.sql("DELETE FROM reports WHERE id = $1", [id]),
  };
  for (const act of ["preserve", "close"] as const) for (const place of PLACES) for (const [other, change] of Object.entries(OTHERS)) {
    it(`${act}: ${other} ${place}`, async () => {
      const [a, b] = [await k.people.person(), await k.people.person()];
      const id = await k.report(a, b);
      const now = () => k.sql("SELECT preserved, outcome, closed_by, note FROM reports WHERE id = $1", [id]);
      let before: unknown;
      const doing = (answer: string) => async () => { await change(id); before = await now(); return answer; };
      const early = place === PLACES[0];
      const asked = act === "preserve" ? (early ? [doing("p")] : ["p", doing("preserve")])
        : early ? ["c", "1", doing("Nothing in it."), ...other === "preserved" ? ["back"] : []] : ["c", "1", "Nothing in it.", doing("close")];
      const printed = await k.stand(["1", "1", ...asked, ...act === "preserve" && early && other === "closed" ? ["back"] : [],
        ...other === "deleted" ? [] : ["b"], "b", "q"]).catch((error: Error) => [error.message.slice(0, 400)]);
      say(`REPORT ${act}, ${other} ${place}`, printed.filter((line) => /Nothing was done|Done\.|Closed\.|^Now the|asked once|answers left/.test(line)));
      expect.soft(await now()).toEqual(before);
      expect.soft(printed.join("\n")).not.toMatch(/^Done\.|^Closed\./m);
    });
  }
});

it("the narrow window: is a name shown on the confirmation, or a decision offered on a report nobody can read?", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand(["1", "1", "s", "1", "no", "b", "b", "q"], { width: 18 });
  say("NARROW", printed);
  expect.soft(printed.join("\n")).not.toContain(b.handle);
});
