// K3d2 point 8: "every report of a flood line can be opened"; and what stands under a report that was opened with `m`.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => {
  await k.empty();
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach' WHERE closed_at IS NULL");
});

it.each([2, 3, 5])("a line of %i reports: m, again and again, reaches each of them", async (n) => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  for (let i = 1; i <= n; i++) await k.report(a, b, { text: `words number ${i} end` });
  const printed = await k.stand(["1", "1", ...Array<string>(3 * n).fill("m"), "b", "b", "q"]);
  const text = printed.join("\n");
  const seen = Array.from({ length: n }, (_, i) => text.includes(`words number ${i + 1} end`));
  say("FLOOD", { n, seen, offered: printed.find((line) => line.includes("m more")) });
  expect(seen).toEqual(Array(n).fill(true));
});

it("what was decided on one report does not stand under the next one", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const ids = [await k.report(a, b, { text: "the first" }), await k.report(a, b, { text: "the second" })];
  const printed = await k.stand(["1", "1", "p", "preserve", "m", "b", "b", "q"]);
  const second = printed.slice(printed.lastIndexOf("Words of the reporter:"));
  say("NOTICE UNDER THE NEXT", { shown: second, preserved: await k.sql("SELECT id = $1 AS first, preserved FROM reports ORDER BY created_at", [ids[0]]) });
  expect(second.join("\n")).toContain("the second");
  expect(second).not.toContain("Done.");
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach' WHERE closed_at IS NULL");
});

it("m where there is nothing more", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand(["1", "1", "m", "b", "q"]).catch((error: Error) => [error.message.split("\n")[0]!]);
  say("M WITH NOTHING", printed.slice(-4));
});

it("log lines of a sitting with m and a decision", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  await k.report(a, b);
  const before = (await k.sql("SELECT n::text FROM staff_log")).map((row) => row.n as string);
  const printed = await k.stand(["1", "1", "m", "s", "1", "suspend", "b", "b", "q"]);
  say("LOG", (await k.sql("SELECT n::text, action, report_id FROM staff_log WHERE n::text <> ALL($1) ORDER BY n", [before])).map((line) => [line.n, line.action, line.report_id]));
  expect(printed.join("\n")).toContain("Done.");
});

it("the last page: its only line is closed; what stands then?", async () => {
  const b = await k.people.person();
  for (let i = 0; i < 11; i++) await k.report(await k.people.person(), b);
  const printed = await k.stand(["1", "n", "1", "c", "1", "Nothing in it.", "close", "b", "b", "q"]);
  say("LAST PAGE", printed.filter((line) => /^Open reports|^\d+\. |^Closed/.test(line)).slice(-3));
});
