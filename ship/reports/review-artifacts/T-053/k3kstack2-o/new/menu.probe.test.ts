// What stands on ONE screen together, through the real menu over a real database.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Pool } from "pg";

import { runMenu } from "@src/staff/menu.js";
import { decisionsOn, type Decisions, type DecisionProgress } from "@src/staff/decisions.js";
import { kit, say, type Kit, type Typed } from "../o/c2/kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
const real = (staff = "s1") => decisionsOn(k.command, staff);

const report = (by: string, about: string) => k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
  VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [newOpaqueId("rpt"), by, about]);

async function menus(answers: Typed[], act: Partial<Decisions> = {}, pool: Pool = k.command) {
  const pages: string[] = [""];
  const states: DecisionProgress[] = [];
  await runMenu({ pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: { ...decisionsOn(pool, "s1"), ...act }, onDecision: (s) => { states.push(s); },
    terminal: { width: () => 80, print: (l) => { pages[pages.length - 1] += `${l.join("\n")}\n`; }, clear: () => { pages.push(""); },
      ask: async (prompt) => {
        const next = answers.shift();
        if (next === undefined) throw new Error(`asked once more: ${prompt}`);
        return typeof next === "string" ? next : await next();
      } } });
  expect(answers).toHaveLength(0);
  return { pages, states, menu: pages.filter((p) => p.includes("q leave")).map((p) => p.split("\n").filter((l) => l
    && !/^(Protection off|1 open reports)/.test(l)).join(" ")) };
}

it("N1 a code was made, a second one is begun and cancelled", async () => {
  const { menu } = await menus(["3", "no", "new", "", "3", "no", "back", "q"]);
  say("N1", menu);
  expect(menu.at(-1)).not.toMatch(/A code was made\. Nothing was done\./);
});

it("N2 a ban with a lost answer, two failed readings, a code begun and cancelled", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await report(a.accountId, b.accountId);
  let down = false;
  const pool = { connect: async () => { if (down) throw new Error("offline"); return k.command.connect(); } } as unknown as Pool;
  const { menu } = await menus(["1", "1", "x", "1", "ban", "2", "3", "no", "back", "q"], {
    ban: async (...x) => { expect((await real().ban(...x)).answer).toBe("done"); down = true; return { answer: "unsure" }; } }, pool);
  say("N2", { menu, status: await k.status(b.accountId) });
  expect(await k.status(b.accountId)).toBe("banned");
  expect.soft(menu.at(-1)).not.toContain("Nothing was done.");
});

it("N3 a closing with an unknown answer that landed a moment later, tried again by the same staff member", async () => {
  const person = await k.people.person();
  const { menu } = await menus(["4", person.handle, "close", "4", person.handle, async () => {
    expect((await real("s1").closeAccount(person.accountId)).answer).toBe("done"); return "close";
  }, "q"], { closeAccount: async () => ({ answer: "unsure" }) });
  say("N3", { menu, log: (await k.lines()).filter((l) => l.account_id === person.accountId).map((l) => `${l.staff} ${l.action}`) });
  expect.soft(menu.at(-1)).not.toContain("A colleague");
});

it("N4 the answer of the COMMIT of a plain code is lost: one row, no code on any screen, no code in the log", async () => {
  const before = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n;
  let made: string | undefined;
  const { menu, pages, states } = await menus(["3", "no", "new", "2", "b", "q"], { invite: async (...x) => {
    const r = await real().invite(...x); if (r.answer === "done") made = r.code; return { answer: "unsure" }; } });
  say("N4", { menu, states });
  expect(made).toBeTruthy();
  expect((await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n).toBe(before + 1);
  const flat = pages.join("").replace(/[^A-Za-z0-9]/g, "");
  expect(flat).not.toContain(made!.replace(/[^A-Za-z0-9]/g, ""));
  expect(JSON.stringify(await k.sql("SELECT * FROM staff_log"))).not.toContain(made!);
});

it("N5 a code is shown once: not on any later screen", async () => {
  const { pages } = await menus(["3", "no", "new", "", "2", "b", "1", "b", "3", "no", "back", "q"]);
  const code = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
  expect(pages.filter((p) => code.test(p))).toHaveLength(1);
});

it("N6 the bio of a person whose account we closed, and of one who deleted it, on every screen", async () => {
  await k.sql("DELETE FROM reports");
  for (const way of ["us", "person"]) {
    const [a, b] = [await k.people.person(), await k.people.person()];
    await k.sql("UPDATE accounts SET bio = 'SECRETBIO' WHERE id = $1", [b.accountId]);
    await report(a.accountId, b.accountId);
    await k.sql("UPDATE reports SET bio = NULL");
    if (way === "us") await real().closeAccount(b.accountId); else await k.people.send("DELETE", "/v1/account", b);
    const { pages } = await menus(["1", "1", "b", "b", "4", b.handle, "back", "q"]);
    say("N6", { way, lines: pages.join("").split("\n").filter((l) => /closed|deleted|Bio now/i.test(l)) });
    expect(pages.join("")).not.toContain("SECRETBIO");
    await k.sql("DELETE FROM reports");
  }
});
