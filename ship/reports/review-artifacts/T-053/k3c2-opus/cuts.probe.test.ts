// The database is lost at each step of the closing and of the code: what the screen says, and what is really there.
import { afterAll, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Fault, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

// The statement, and how many times it is let through first (the closing has a COMMIT, then the code has one).
const CLOSE: [string, number][] = [["pg_advisory_xact_lock", 0], ["DELETE FROM sessions", 0], ["UPDATE accounts SET status", 0],
  ["INSERT INTO account_erasures", 0], ["INSERT INTO staff_log", 0], ["pg_notify", 0], ["COMMIT", 1]];
const CODE: [string, number][] = [["INSERT INTO invitations", 0], ["INSERT INTO staff_log", 1], ["COMMIT", 2]];
const cases = (list: [string, number][], faults: Fault[]) => list.flatMap(([text, after]) => faults.map((fault) => [fault, text, after] as const));

async function lost(fault: Fault, text: string, after: number, of: "close" | "code") {
  const person = await k.people.person();
  const way = await k.through(fault, text);
  const codes = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n;
  // Armed when the word is typed; the second look has a COMMIT of its own, which is let through.
  const printed = await k.stand(["4", person.handle, async () => { way.arm(after); return "close"; }, "", "q"], { pool: way.pool });
  await delay(300);
  const closed = await k.status(person.accountId) === "closed";
  const made = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n - codes;
  const said = printed.slice(printed.findIndex((line) => line.includes("[close]")) + 1)
    .filter((line) => line !== "<clear>" && !line.startsWith("Protection off") && !line.startsWith("1 open") && !line.startsWith("> "))
    .map((line) => /^([A-Z0-9]{4} ?){4}$/.test(line) ? "<code>" : line).join(" / ");
  await way.end();
  say("CUT", `${of} | ${fault} | ${text} | hit ${way.hit()} | closed ${closed} code ${made} | ${said}`);
  expect(way.hit()).toBe(true);
  if (/Nothing was done/.test(said)) expect(closed).toBe(false);
  if (/old account is closed/.test(said)) expect(closed).toBe(true);
  if (/<code>/.test(said)) expect([closed, made]).toEqual([true, 1]);
  if (/No code could be made/.test(said)) expect(made).toBe(0);
  // The way on: the same handle again, with a database that answers.
  const next = await k.stand(["4", person.handle, closed ? "yes" : "close", "", "q"]);
  expect(k.codeOf(next)).toBeDefined();
}
it.each(cases(CLOSE, ["drop before", "drop after"]))("closing: %s at %s", (fault, text, after) => lost(fault, text, after, "close"));
it.each(cases(CODE, ["drop before", "drop after"]))("code: %s at %s", (fault, text, after) => lost(fault, text, after, "code"));
it("closing: no answer to COMMIT", () => lost("answer never", "COMMIT", 1, "close"));
it("code: no answer to COMMIT", () => lost("answer never", "COMMIT", 2, "code"));

it("plain code: lost at COMMIT", async () => {
  for (const fault of ["drop before", "drop after"] as const) {
    const way = await k.through(fault, "COMMIT");
    const before = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n;
    const printed = await k.stand(["3", async () => { way.arm(0); return "no"; }, "q"], { pool: way.pool });
    await delay(300);
    say("CUT", `plain | ${fault} | COMMIT | hit ${way.hit()} | code ${(await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n - before} | ${printed.filter((l) => /code/.test(l) && !/Make an/.test(l)).join(" / ")}`);
    await way.end();
  }
});
it("the second look is lost", async () => {
  const person = await k.people.person();
  const way = await k.through("drop before", "lower(a.handle)");
  const printed = await k.stand(["4", person.handle, async () => { way.arm(0); return "close"; }, "q"], { pool: way.pool });
  say("CUT", `second look | hit ${way.hit()} | ${await k.status(person.accountId)} | ${printed.slice(-3).join(" / ")}`);
  await way.end();
  expect(await k.status(person.accountId)).toBe("active");
});
