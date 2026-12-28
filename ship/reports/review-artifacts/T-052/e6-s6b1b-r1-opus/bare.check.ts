// F-T-052-1560 again: one person with several ready rows; the step takes one. The person first in each pair, then second.
// @ts-nocheck
import { eraseBarePairStep } from "@erase/last-step.js";
import { eraseProfileStep } from "@erase/profile-step.js";
import { makeKit } from "./kit.ts";

const { world, sql, person } = makeKit();

it.each([["first", ["a_d", "b_l", "c_m"]], ["second", ["z_d", "b_l", "c_m"]]])("the person stands %s in both rows", async (_side, [d, l, m]) => {
  await person(d, "closed", 700);
  await person(l);
  await person(m);
  for (const other of [l, m]) {
    const id = `f_${other}`;
    await sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at, chat_erased_at)
      VALUES ($1, $2, $3, now() - interval '2000 hours', now() - interval '100 hours', now())`, [id, ...[d, other].sort()]);
    for (const table of ["pair_notice", "consent_owners"]) await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
  }
  expect(await eraseProfileStep(world.pool, d)).toBe(true);
  expect(await eraseBarePairStep(world.pool, `f_${l}`)).toBe("deleted");
  expect(await sql("SELECT id FROM friendships")).toEqual([{ id: `f_${m}` }]);
});

it("where the person of the slice's test stands", async () => {
  const seen = [];
  for (let i = 0; i < 12; i++) {
    const [d, l] = await world.two(), m = await world.people.person();
    seen.push([d.accountId < l.accountId, d.accountId < m.accountId].map((is) => (is ? "first" : "second")).join("/"));
  }
  console.log("d stands", seen.join(" "));
});
