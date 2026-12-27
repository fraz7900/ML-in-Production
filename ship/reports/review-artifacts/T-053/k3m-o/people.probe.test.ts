// Decisions about people and their audit lines: my candidates and question 2. The facts are printed; `expect` holds what must
// be true. Real routes, real decisions, the real menu; only the terminal is a stand-in.
import { afterEach, beforeEach, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { delay, kit, say, type Kit } from "./old/m/c2/kit.js";

let k: Kit;
beforeEach(async () => { k = await kit(); });
afterEach(async () => { await k?.close(); });
const act = (staff = "s1") => decisionsOn(k.command, staff);
const pages = (out: string[]) => out.join("\n").split("<clear>").filter(Boolean);
const actions = async () => (await k.lines()).map((line) => `${line.staff} ${line.action}${line.report_id ? ` ${line.report_id.slice(-4)}` : ""}`);
const codes = () => k.sql("SELECT after_account_id AS after FROM invitations");
const KEY = "SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)";
const report = async (by: { accountId: string }, about: { accountId: string }) => {
  const reply = await k.people.send("POST", "/v1/reports", by as never, { targetAccountId: about.accountId, context: "profile", category: "other" });
  expect(reply.statusCode).toBe(204);
  return (await k.sql("SELECT id FROM reports ORDER BY created_at DESC, id LIMIT 1"))[0].id as string;
};

it("1 old handle of a line whose newer account is closed too: does the advice ever work?", async () => {
  const a = await k.people.person();
  await act().closeAccount(a.accountId);
  const made = await act().invite(a.accountId);
  if (made.answer !== "done") throw new Error(made.answer);
  const b = await k.joined(made.code);
  await act().closeAccount(b.accountId);
  const out = await k.stand(["4", a.handle, "code", "4", a.handle, "code", "4", b.handle, "code", "", "q"]);
  say("1", { menus: pages(out).filter((page) => page.includes("q leave")).map((page) => page.split("\n").find((line)=>line&&!/^(Protection off|1 open reports|> )/.test(line))), codes: await codes(), question: out.filter((line) => /^(This account is already|Closed:)/.test(line)) });
  // The code goes to the newest account only.
  expect(await codes()).toEqual([{ after: b.accountId }]);
});

it("5 `m` after a colleague closed the other report", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const [one, two] = [await report(a, b), await report(a, b)];
  const out = await k.stand(["1", "1", async () => {
    const shown = (await k.lines()).filter((line) => line.action === "open_report").map((line) => line.report_id);
    const other = [one, two].find((id) => !shown.includes(id))!;
    await k.sql("UPDATE reports SET opened_at = now() WHERE id = $1", [other]);
    expect((await act("s2").close(other, "no_breach", "Looked at.")).answer).toBe("closed");
    return "m";
  }, "b", "b", "q"]);
  say("5", { actions: await actions(), pages: pages(out).filter((page) => page.includes("b back: [")).map((page) => page.split("\n").filter((line) => /^Report:|b back/.test(line))) });
});

it("6 interrupted after the word close, while the handle is looked up again", async () => {
  const a = await k.people.person();
  let gone = false;
  let n = 0;
  const pool = { connect: async () => { if (armed && ++n === 1) gone = true; return k.command.connect(); } };
  let armed = false;
  const { runMenu } = await import("@src/staff/menu.js");
  const states: string[] = [];
  const answers = ["4", a.handle, "close"];
  const printed: string[] = [];
  const done = runMenu({ pool: pool as never, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: act(), isInterrupted: () => gone, onDecision: (state) => { states.push(state); }, terminal: { width: () => 80,
      print: (lines) => { printed.push(...lines); }, clear: () => { printed.push("<clear>"); },
      ask: async () => { const next = answers.shift(); if (next === undefined || gone) throw new Error("left"); if (next === "close") armed = true; return next; } } });
  await expect(done).rejects.toThrow("left");
  say("6", { status: await k.status(a.accountId), states, actions: await actions() });
});

it("7 closing while the key of the account is held for 5 seconds: how long, and what is said", async () => {
  const a = await k.people.person();
  const holder = await k.suite.pool.connect();
  const started = Date.now();
  try {
    await holder.query("BEGIN");
    await holder.query(KEY, [a.accountId]);
    const free = delay(5_000).then(() => holder.query("COMMIT"));
    const closing = await act().closeAccount(a.accountId);
    const took = Date.now() - started;
    await free;
    await holder.query("BEGIN");
    const b = await k.people.person();
    await holder.query(KEY, [b.accountId]);
    const second = Date.now();
    const barred = await act().ban(b.accountId, "rules");
    say("7", { closing, took, ban: barred, banTook: Date.now() - second });
    await holder.query("COMMIT");
  } finally {
    holder.release();
  }
});

it.each([["plain", "drop before"], ["plain", "drop after"], ["linked", "drop before"], ["linked", "drop after"]] as const)(
  "Q2 %s code, the connection is lost at its COMMIT (%s)", async (kind, fault) => {
    const a = await k.people.person();
    if (kind === "linked") await act().closeAccount(a.accountId);
    const before = await actions();
    const lost = await k.through(fault, "COMMIT");
    try {
      const real = decisionsOn(lost.pool, "s1");
      const invite: typeof real.invite = (...args) => { lost.arm(); return real.invite(...args); };
      const out = await k.stand(kind === "plain" ? ["3", "no", "new", "", "q"] : ["4", a.handle, "code", "", "q"], { act: { invite } });
      const menus = pages(out).slice(-2).map((page) => page.split("\n").find((line)=>line&&!/^(Protection off|1 open reports|> )/.test(line)));
      const lines = (await actions()).slice(before.length).filter((line) => line.includes("invite"));
      say(`Q2 ${kind} ${fault}`, { hit: lost.hit(), menus, lines, codes: (await codes()).length, shown: k.codeOf(out) ?? null });
      expect(k.codeOf(out)).toBeUndefined();
      expect(lines.length).toBe((await codes()).length);
      for (const menu of menus) expect(menu).toContain("It is not known whether a code was made");
    } finally {
      await lost.end();
    }
  });

it("Q2 the command is left while the code waits, and left between the code and the screen", async () => {
  const a = await k.people.person();
  await act().closeAccount(a.accountId);
  for (const shownAccountId of [undefined, a.accountId]) {
    let left = false;
    const holder = await k.suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE staff_log IN SHARE MODE");
      const making = act().invite(shownAccountId ?? "nobody", 14, { stillHere: () => !left, ...shownAccountId && { shownAccountId } });
      await delay(300);
      left = true;
      await holder.query("COMMIT");
      const answer = await making;
      say("Q2 left", { answer, codes: (await codes()).length, lines: (await actions()).filter((line) => line.includes("invite")) });
      expect(answer).toEqual({ answer: "left" });
      expect(await codes()).toEqual([]);
    } finally {
      holder.release();
    }
  }
});

it("Q2 another account: the shown one is closed, replaced and closed again while the code waits for the key", async () => {
  const a = await k.people.person();
  await act().closeAccount(a.accountId);
  const first = await act("s2").invite(a.accountId);
  if (first.answer !== "done") throw new Error(first.answer);
  const holder = await k.suite.pool.connect();
  let b: { accountId: string };
  try {
    const joining = k.joined(first.code).then(async (person) => { b = person; expect((await act("s2").closeAccount(person.accountId)).answer).toBe("done"); });
    const asked = Promise.all(Array.from({ length: 8 }, (_, i) => delay(i * 6).then(() => act().invite(a.accountId, 14, { shownAccountId: a.accountId }))));
    await joining;
    const answers = (await asked).map((one) => one.answer);
    const late = await act().invite(a.accountId, 14, { shownAccountId: a.accountId });
    const linked = (await codes()).map((row) => row.after === a.accountId ? "a" : row.after === b.accountId ? "b" : "none");
    say("Q2 other account", { answers, late: late.answer, linked });
    expect(late.answer).toBe("changed");
    expect(linked).not.toContain("b");
    expect(linked.length).toBe(answers.filter((one) => one === "done").length);
  } finally {
    holder.release();
  }
});

it("Q4 what the log and the server's lines hold after a sitting of every decision", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.people.send("PUT", "/v1/me/profile", b, { languages: ["en"], interests: ["music"], bio: "BioMarkerText" });
  await report(a, b);
  const out = await k.stand(["1", "1", "e", "empty", "s", "1", "suspend", "p", "preserve", "c", "1", "NoteMarkerText", "close", "b", "b",
    "2", "1", "lift", "b", "4", b.handle, "close", "", "4", b.handle, "code", "", "3", "no", "new", "", "q"]);
  const rows = await k.sql("SELECT * FROM staff_log ORDER BY n");
  const text = JSON.stringify(rows) + k.logs.join("\n");
  const code = k.codeOf(out)!;
  say("Q4", { actions: rows.map((row) => [row.action, row.account_id === b.accountId ? "b" : row.account_id, row.report_id ? "report" : null, row.reason]), serverLines: k.logs.length });
  for (const secret of ["BioMarkerText", "NoteMarkerText", a.handle, b.handle, code, code.replaceAll(" ", "")]) expect(text).not.toContain(secret);
  expect(k.logs.join("\n")).not.toContain(b.accountId);
  expect(rows.filter((row) => row.action === "invite").every((row) => row.account_id === null)).toBe(true);
  // Every code once on the screen, in all pages.
  const flat = out.join("").replace(/\s/g, "");
  for (const line of out.filter((_, i) => out[i - 1]?.startsWith("Invitation code ("))) expect(flat.split(line.replaceAll(" ", "")).length - 1).toBe(1);
});
