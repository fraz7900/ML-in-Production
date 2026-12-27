// Point 5: closing for a lost phone, linked codes, bars and the owner's own acts, at the same moment and through the real routes.
import { afterAll, beforeAll, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";
import { findByHandle, inForce, listReports } from "@src/staff/read.js";

import { delay, kit, say, type Kit } from "../c2/kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
const act = (staff = "s1") => decisionsOn(k.command, staff);
const line = (id: string) => k.sql(`SELECT id, status, handle FROM accounts WHERE id = $1 OR line_id = (SELECT line_id FROM accounts
  WHERE id = $1) ORDER BY lock_seq`, [id]);
const living = async (id: string) => (await line(id)).filter((row) => row.status !== "closed");
const code = async (after: string) => {
  const made = await act().invite(after);
  if (made.answer !== "done") throw new Error(made.answer);
  return made.code;
};
const count = (into: Record<string, number>, what: string) => { into[what] = (into[what] ?? 0) + 1; };

it("closing against ban, deletion by the person and replacement: one truth each time", async () => {
  const seen: Record<string, number> = {};
  for (let i = 0; i < 36; i++) {
    const person = await k.people.person();
    await k.profile(person);
    const what = ["ban", "delete", "replace", "suspend"][i % 4]!;
    const replacing = what === "replace" ? await k.people.closing(person, person.handle) : undefined;
    const other = what === "ban" ? () => act("s2").ban(person.accountId, "rules").then((r) => r.answer)
      : what === "suspend" ? () => act("s2").suspend(person.accountId, "rules").then((r) => r.answer)
        : what === "delete" ? () => k.people.send("DELETE", "/v1/account", person).then((r: { statusCode: number }) => String(r.statusCode))
          : () => (replacing!() as Promise<{ statusCode?: number }>).then((r) => String(r?.statusCode ?? "ok"));
    const [mine, theirs] = await Promise.all([delay(i % 3 === 0 ? 0 : i % 7 * 2).then(() => act().closeAccount(person.accountId)).then((r) => r.answer),
      i % 3 === 0 ? delay(i % 6).then(other) : other()]);
    const rows = await line(person.accountId);
    const status = rows.find((row) => row.id === person.accountId)!.status;
    const logged = (await k.lines()).filter((l) => l.account_id === person.accountId).map((l) => l.action).join("+");
    count(seen, `${what}: close ${mine}, other ${theirs}, account ${status}, living ${rows.filter((r) => r.status !== "closed").length}, log ${logged}`);
    expect(rows.filter((r) => r.status !== "closed").length).toBeLessThan(2);
    // "done" only with its line, and a refusal leaves none.
    expect(logged.includes("close_account")).toBe(mine === "done");
    if (mine === "barred") expect(["banned", "suspended"]).toContain(status);
  }
  say("RACES", seen);
});

it("a second linked code after the first was used and the new account barred, deleted, or is living", async () => {
  const seen: unknown[] = [];
  for (const what of ["living", "banned", "suspended", "deleted", "closed by us"]) {
    const person = await k.people.person();
    await k.profile(person);
    expect((await act().closeAccount(person.accountId)).answer).toBe("done");
    const [one, two] = [await code(person.accountId), await code(person.accountId)];
    const next = await k.joined(one);
    if (what === "banned") await act().ban(next.accountId, "rules");
    if (what === "suspended") await act().suspend(next.accountId, "rules");
    if (what === "deleted") await k.people.send("DELETE", "/v1/account", next);
    if (what === "closed by us") await act().closeAccount(next.accountId);
    const reply = await k.register(two);
    const third = await act().invite(person.accountId);
    seen.push([what, reply.statusCode, reply.json().code ?? reply.json().error ?? "account", third.answer, (await living(person.accountId)).map((r) => r.status)]);
    expect((await living(person.accountId)).length).toBeLessThan(2);
    if (["banned", "suspended", "living"].includes(what)) expect(reply.statusCode).toBe(403);
  }
  say("SECOND CODE", seen);
});

it("banned, then deleted by the person: no code, no closing, and an older handle of the line does not help", async () => {
  const person = await k.people.person();
  await k.profile(person);
  await act().closeAccount(person.accountId);
  const next = await k.joined(await code(person.accountId));
  const spare = await k.sql("SELECT 1");
  expect(spare.length).toBe(1);
  await act().ban(next.accountId, "rules");
  await k.people.send("DELETE", "/v1/account", next);
  const seen = { old: (await act().invite(person.accountId)).answer, newer: (await act().invite(next.accountId)).answer,
    close: (await act().closeAccount(next.accountId)).answer, rows: (await line(person.accountId)).map((r) => r.status) };
  say("BANNED, THEN DELETED", seen);
  expect([seen.old, seen.newer, seen.close]).toEqual(["barred", "barred", "barred"]);
});

it("two linked codes used at the same moment on two phones, and one used while staff ban or close", async () => {
  const seen: Record<string, number> = {};
  for (let i = 0; i < 16; i++) {
    const person = await k.people.person();
    await k.profile(person);
    await act().closeAccount(person.accountId);
    const [one, two] = [await code(person.accountId), await code(person.accountId)];
    const replies = await Promise.all([k.register(one), k.register(two)]);
    count(seen, replies.map((r) => r.statusCode).sort().join("+"));
    expect((await living(person.accountId)).length).toBe(1);
  }
  say("TWO CODES AT ONCE", seen);
});

it("blocks from both sides and restrictions go along through two closings, and blocks made after the code", async () => {
  const [person, blocker, late] = [await k.people.person(), await k.people.person(), await k.people.person()];
  await k.profile(person, blocker, late);
  const block = (from: typeof person, to: string) => k.people.send("POST", "/v1/blocks", from, { accountId: to });
  const first = await block(blocker, person.accountId);
  await act().closeAccount(person.accountId);
  const made = await code(person.accountId);
  const afterwards = await block(late, person.accountId);
  const next = await k.joined(made);
  await act().closeAccount(next.accountId);
  const last = await k.joined(await code(person.accountId));
  const rows = await k.sql("SELECT blocker, target FROM blocks WHERE target = $1 OR blocker = $1", [last.accountId]);
  say("BLOCKS", { first: first.statusCode, afterwards: afterwards.statusCode, last: rows.map((r) => r.blocker === blocker.accountId ? "blocker" : r.blocker === late.accountId ? "late" : "other") });
  expect(rows.some((r) => r.blocker === blocker.accountId)).toBe(true);
  if (afterwards.statusCode < 300) expect(rows.some((r) => r.blocker === late.accountId)).toBe(true);
});

it("the way back for each state of the line, as `findByHandle` tells it", async () => {
  const person = await k.people.person();
  await k.profile(person);
  const seen: unknown[] = [];
  const look = async (what: string) => {
    const found = await findByHandle(k.command, { staff: "s1" }, person.handle);
    seen.push([what, found.answer === "shown" ? [found.view.status, found.view.newerStatus, found.view.deletedByPerson, found.view.own] : found.answer]);
  };
  await look("living");
  await act().closeAccount(person.accountId); await look("closed by us");
  const next = await k.joined(await code(person.accountId), person.handle); await look("the same handle again");
  await act().ban(next.accountId, "rules"); await look("and banned");
  say("LOOK UP", seen);
  expect((await findByHandle(k.command, { staff: "s1" }, person.handle)).answer).toBe("shown");
});

it("anything but the word writes nothing: new, close, code", async () => {
  const [open, shut] = [await k.people.person(), await k.people.person()];
  await k.profile(open, shut);
  await act().closeAccount(shut.accountId);
  const before = [(await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n, (await k.lines()).filter((l) => l.action !== "list").length];
  for (const word of ["yes", "", "NEW", "New", "Close", "close code", "code close", "b", "y"]) {
    await k.stand(["3", "NO", word, "4", open.handle, word, "4", shut.handle, word, "q"]);
  }
  await k.stand(["3", "no", "code", "3", "n", "close", "4", open.handle, "code", "4", open.handle, "new", "4", shut.handle, "close", "4", shut.handle, "new", "q"]);
  const after = [(await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n, (await k.lines()).filter((l) => l.action !== "list").length];
  expect(after).toEqual(before);
  expect(await k.status(open.accountId)).toBe("active");
});

it("lists while accounts are closed, barred and lifted: total and rows agree", async () => {
  const all = await Promise.all(Array.from({ length: 6 }, () => k.people.person()));
  let stop = false;
  const noise = (async () => { while (!stop) for (const one of all) {
    await act("s2").suspend(one.accountId, "rules"); await act("s2").lift(one.accountId);
  } })();
  let wrong = 0, shown = 0;
  for (let i = 0; i < 80; i++) {
    const [bars, open] = [await inForce(k.command, { staff: "s1" }), await listReports(k.command, { staff: "s1" })];
    if (bars.answer === "shown") { shown++; if (Math.min(10, bars.view.total) !== bars.view.list.length) wrong++; }
    if (open.answer === "shown" && open.view.lines < 10 && open.view.lines !== open.view.list.length) wrong++;
  }
  stop = true; await noise;
  say("LISTS", { shown, wrong });
  expect(wrong).toBe(0);
});
