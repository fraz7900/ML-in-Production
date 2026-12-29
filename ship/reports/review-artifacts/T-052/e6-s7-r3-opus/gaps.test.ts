// Opus, round 3: two states that S7 never reaches. Each story is green on the right job and red with the fault of its name.
import type { Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { world } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-world.js";

type World = Awaited<ReturnType<typeof world>>;
async function story(what: (w: World) => Promise<void>) {
  const w = await world(0);
  let first: unknown;
  try { await what(w); } catch (error) { first = error; throw error; } finally { await w.close(first); }
}

// Section 2: "A suspension or ban alone erases nothing". Fault: bothBarred.
it("erases no chat of two people who are both suspended", () => story(async (w) => {
  const [A, B] = w.everyone as [Person, Person];
  const ab = await w.friends(A, B);
  for (const who of [A, B]) expect(await w.suspended(who)).toBe("done");
  await w.advance(w.m.v + 80);
  const left = await w.eyes.query("SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1", [ab]);
  expect(left.rows, w.say()).toEqual([{ n: 10 }]);
}), 60_000);

// Section 6: `blocks` stay. Fault: blockBack.
it("keeps a person's block when the other one blocks back", () => story(async (w) => {
  const [A, B] = w.everyone as [Person, Person];
  await w.friends(A, B);
  await w.block(A, B);
  await w.quiet();
  const mark = await w.writes.mark();
  await w.block(B, A);
  await w.quiet();
  expect((await w.writes.since(mark)).filter((one) => one.t === "blocks").map((one) => one.op), w.say()).toEqual(["INSERT"]);
}), 60_000);
