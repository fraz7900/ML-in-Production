// Trial (a), (b), (c) of the brief: findings 1281, 1282, 1283, and the accept around the end of a request (1288).
// Usage: DEPLOY_ENV=test tsx trial/races.ts [sweep a b long c accept]
import { accept, close, create, LIMITS, sweep, type Ask, type Created, type Order } from "./requests.js";
import { check, failed, gate, openWorld, wait, type Someone, type World } from "./world.js";

const show = (value: unknown) => JSON.stringify(value);
const settle = async (work: Promise<Created>): Promise<string> => {
  try {
    const out = await work;
    return "refused" in out ? out.refused : out.held ? "held" : "shown";
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
};
const pendingOf = async (world: World, who: Someone) =>
  (await world.pool.query<{ held: boolean }>("SELECT held FROM talk_requests WHERE requester = $1 AND status = 'pending' AND expires_at > now()", [who.id])).rows;

// 1281. x = B->A, y = C->B, z = A->C, all over, x < y < z; then A asks B, B asks C, C asks A.
async function circle(world: World, order: Order, forced: boolean, held = false): Promise<string[]> {
  const [a, b, c] = await world.people(3) as [Someone, Someone, Someone];
  const id = (letter: string) => `treq_${letter.repeat(8)}${Math.random().toString(36).slice(2).padEnd(16, "0").slice(0, 16)}` as const;
  await world.seed(b, a, "pending", { id: id("x"), held });
  await world.seed(c, b, "pending", { id: id("y"), held });
  await world.seed(a, c, "pending", { id: id("z"), held });
  const rowPause = forced ? 0.15 : 0;
  // All three stand between their tidying and their insert, or 400 ms have passed: under revision 5 they come one by one.
  const [together, arrived] = [gate(), { count: 0 }];
  const beforeInsert = async () => {
    if (++arrived.count === 3) together.open();
    await Promise.race([together.wait(), wait(400)]);
  };
  const started: Promise<string>[] = [];
  for (const [by, to] of [[a, b], [b, c], [c, a]] as const) {
    started.push(settle(create(world.pool, { by, to: to.id, rowPause, ...(forced && { beforeInsert }) }, order)));
    if (forced) await wait(40);
  }
  return Promise.all(started);
}

async function trialA(world: World): Promise<void> {
  console.log("\n(a) F-T-041-1281: three creates in a circle over three old rows");
  for (const held of [false, true]) {
    const old = await circle(world, "rev4", true, held);
    check(`revision 4 deadlocks (old rows ${held ? "held" : "shown"})`, old.includes("40P01"), show(old));
    const now = await circle(world, "rev5", true, held);
    check(`revision 5 does not: all three are made (old rows ${held ? "held" : "shown"})`, now.every((out) => out === "shown"), show(now));
  }
  const ROUNDS = 100;
  for (const order of ["rev4", "keys", "rev5"] as const) {
    const seen = new Map<string, number>();
    for (let round = 0; round < ROUNDS; round++) {
      for (const out of await circle(world, order, false)) seen.set(out, (seen.get(out) ?? 0) + 1);
    }
    const detail = `${ROUNDS} rounds, not forced: ${show([...seen])}`;
    if (order === "rev5") check("revision 5 at full speed: every create is made", seen.get("shown") === 3 * ROUNDS, detail);
    else console.log("    ", order, detail);
  }
  let mutant = 0;
  for (let round = 0; round < 60 && !mutant; round++) {
    const [a, b] = await world.people(2) as [Someone, Someone];
    const both = await Promise.all([settle(create(world.pool, { by: a, to: b.id }, "unordered")), settle(create(world.pool, { by: b, to: a.id }, "unordered"))]);
    if (both.includes("40P01")) mutant = round + 1;
  }
  check("the mutant without the fixed order of the two keys deadlocks", mutant > 0, `in round ${mutant}`);
}

// 1282. Somebody holds A's old row; the create reads its facts or waits; then something changes; then the holder ends.
type Change = { name: string; want: string; act: (world: World, a: Someone, b: Someone) => Promise<unknown>; undo?: (world: World) => Promise<unknown> };
const CHANGES: Change[] = [
  { name: "the switch goes off", want: "practice_off",
    act: ({ look }) => look.query("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'"),
    undo: ({ look }) => look.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'") },
  { name: "A signs out (DELETE /v1/session)", want: "unauthorized", act: async ({ calls }, a) => {
    const { statusCode } = await calls.send("DELETE", "/v1/session", a.person);
    if (statusCode !== 204) throw new Error(`sign-out ${statusCode}`);
  } },
  { name: "B switches receiving off", want: "held", act: ({ look }, _a, b) => look.query("UPDATE accounts SET receive_calls = false WHERE id = $1", [b.id]) },
  { name: "A is barred", want: "practice_off", act: ({ look }, a) => look.query("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [a.id]) },
];

async function duringTheWait(world: World, order: Order, change: Change, holder: "sweep" | "cancel" | "other create"): Promise<string> {
  const [a, b, c] = await world.people(3) as [Someone, Someone, Someone];
  const [inside, release] = [gate(), gate()];
  const hold = async () => { inside.open(); await release.wait(); };
  let holding: Promise<unknown>;
  if (holder === "other create") {
    holding = create(world.pool, { by: c, to: b.id, beforeInsert: hold }, order);
  } else {
    const old = await world.seed(a, c, "pending");
    holding = holder === "sweep" ? sweep(world.pool, [a.id], hold) : close(world.pool, a, old, "cancelled", hold);
  }
  await inside.wait();
  const asking = settle(create(world.pool, { by: a, to: b.id }, order));
  const waited = await world.untilSomebodyWaits(holder === "other create" ? "key" : "row");
  await change.act(world, a, b);
  release.open();
  await holding;
  const out = await asking;
  await change.undo?.(world);
  return waited ? out : `${out} (did not wait)`;
}

async function trialB(world: World): Promise<void> {
  console.log("\n(b) F-T-041-1282: something changes while the create waits");
  for (const holder of ["sweep", "cancel", "other create"] as const) {
    for (const change of CHANGES) {
      if (holder !== "other create") {
        for (const order of ["rev4", "keys"] as const) {
          const out = await duringTheWait(world, order, change, holder);
          check(`${order}, behind a ${holder}, ${change.name}: still made as if nothing had changed`, out === "shown", out);
        }
      }
      const out = await duringTheWait(world, "rev5", change, holder);
      check(`rev5, behind ${holder === "other create" ? "the other key" : `a ${holder}`}, ${change.name}: ${change.want}`, out === change.want, out);
    }
  }
  // The holder rolls back: the old row is still open for the index, and the create itself must close it.
  const [a, b, c] = await world.people(3) as [Someone, Someone, Someone];
  await world.seed(a, c, "pending");
  const [inside, release] = [gate(), gate()];
  const holding = sweep(world.pool, [a.id], async () => { inside.open(); await release.wait(); throw new Error("rolled back"); }).catch(() => "rolled back");
  await inside.wait();
  const asking = settle(create(world.pool, { by: a, to: b.id }, "rev5"));
  const waited = await world.untilSomebodyWaits("row");
  release.open();
  await holding;
  check("rev5, the sweep rolls back: made, and the old row is expired", waited && await asking === "shown" && (await pendingOf(world, a)).length === 1);
}

// A holder that keeps A's old row for long, as an accept does that waits for a call: the create gives up after 2 s.
async function trialLongHolder(world: World): Promise<void> {
  console.log("\n(+) somebody keeps A's old row for 3 s");
  const [a, b, c, d] = await world.people(4) as [Someone, Someone, Someone, Someone];
  await world.seed(a, c, "pending");
  const inside = gate();
  const holding = sweep(world.pool, [a.id], async () => { inside.open(); await wait(3_000); });
  await inside.wait();
  const timed = async (ask: Ask) => { const from = performance.now(); return [await settle(create(world.pool, ask, "rev5")), Math.round(performance.now() - from)] as const; };
  const first = timed({ by: a, to: b.id });
  await world.untilSomebodyWaits("row");
  const [mine, other, free] = await Promise.all([first, timed({ by: d, to: b.id }), timed({ by: c, to: d.id })]);
  check("A gets 503 after 2 s; another asker of B waits no longer than that; a pair beside them does not wait",
    mine[0] === "503" && mine[1] < 2_300 && other[1] < 2_300 && free[0] === "shown" && free[1] < 300, show({ mine, other, free }));
  await holding;

  // Two waits one after the other: B's talk key for 1.2 s, then A's old row. The 2 s are for both together.
  const [e, f, g, h] = await world.people(4) as [Someone, Someone, Someone, Someone];
  await world.seed(e, h, "pending");
  const [atRow, atKey] = [gate(), gate()];
  const row = sweep(world.pool, [e.id], async () => { atRow.open(); await wait(3_600); });
  await atRow.wait();
  const key = create(world.pool, { by: g, to: f.id, beforeInsert: async () => { atKey.open(); await wait(1_200); } }, "rev5");
  await atKey.wait();
  const both = await timed({ by: e, to: f.id });
  check("1.2 s for B's key and then A's old row: 503 after 2 s in all, not after 3.2 s",
    both[0] === "503" && both[1] > 1_800 && both[1] < 2_300 && "id" in await key, show(both));
  await row;
}

// 1283. One create stands between its facts and its insert while the other runs through.
async function twoAtOnce(world: World, order: Order, first: Ask, second: Ask, between: (made: Created) => Promise<unknown>) {
  const [inside, release] = [gate(), gate()];
  const slow = settle(create(world.pool, { ...second, beforeInsert: async () => { inside.open(); await release.wait(); } }, order));
  await inside.wait();
  const quick = create(world.pool, first, order).then(async (made) => { await between(made); return made; });
  // Under the talk key the quick one waits for the slow one; without it, it is through before.
  await Promise.race([quick, world.untilSomebodyWaits("key")]);
  release.open();
  return [await settle(quick), await slow];
}

async function trialC(world: World): Promise<void> {
  console.log("\n(c) F-T-041-1283: the limits, two at once");
  for (const order of ["rev4", "rev5"] as const) {
    const right = order === "rev5";
    const [a, b, c, d] = await world.people(4) as [Someone, Someone, Someone, Someone];
    for (let sent = 0; sent < 19; sent++) await world.seed(a, d, "cancelled", { ageS: 3600 });
    const outs = await twoAtOnce(world, order, { by: a, to: b.id }, { by: a, to: c.id },
      async (made) => "id" in made && close(world.pool, a, made.id, "cancelled"));
    const total = (await world.pool.query("SELECT 1 FROM talk_requests WHERE requester = $1", [a.id])).rowCount;
    check(`${order}: 19 sent, two more at once, the first cancelled: ${right ? "20" : "21, one too many"}`, total === (right ? 20 : 21), `${total} ${show(outs)}`);

    const filled = async (target: Someone, count: number, status: string) => {
      for (const asker of await world.people(count)) await world.seed(asker, target, status, { ageS: status === "pending" ? 1 : 3600 });
    };
    const [r, s, p, q] = await world.people(4) as [Someone, Someone, Someone, Someone];
    await filled(r, 29, "cancelled");
    const shown = await twoAtOnce(world, order, { by: p, to: r.id }, { by: q, to: r.id }, async () => undefined);
    const seen = (await world.pool.query("SELECT 1 FROM talk_requests WHERE recipient = $1 AND NOT held", [r.id])).rowCount;
    check(`${order}: 29 shown today, two askers at once: ${right ? "30" : "31, one too many"}`, seen === (right ? 30 : 31), `${seen} ${show(shown)}`);

    await filled(s, 4, "pending");
    const [t, u] = await world.people(2) as [Someone, Someone];
    const five = await twoAtOnce(world, order, { by: t, to: s.id }, { by: u, to: s.id }, async () => undefined);
    const open = (await world.pool.query("SELECT 1 FROM talk_requests WHERE recipient = $1 AND NOT held AND status = 'pending'", [s.id])).rowCount;
    check(`${order}: four open, two askers at once: ${right ? "5" : "6, one too many"}`, open === (right ? LIMITS.openFor : LIMITS.openFor + 1), `${open} ${show(five)}`);
  }
  const [a, b] = await world.people(2) as [Someone, Someone];
  const key = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const twice = await Promise.all([create(world.pool, { by: a, to: b.id, key }, "rev5"), create(world.pool, { by: a, to: b.id, key }, "rev5")]);
  check("rev5: the same key twice at once: one request, two answers with the same id",
    twice.every((out) => "id" in out) && new Set(twice.map((out) => "id" in out && out.id)).size === 1, show(twice.map((out) => "repeat" in out)));
}

// 1288. One time for state, facts and the insert.
async function trialAccept(world: World): Promise<void> {
  console.log("\n(+) F-T-041-1288: an accept that waits past the end of the request");
  const [a, b] = await world.people(2) as [Someone, Someone];
  const made = await create(world.pool, { by: a, to: b.id, ttlMs: 300 }, "rev5");
  if (!("id" in made)) throw new Error("not made");
  const [inside, release] = [gate(), gate()];
  const holding = close(world.pool, a, made.id, "cancelled", async () => { inside.open(); await release.wait(); throw new Error("rolled back"); }).catch(() => "rolled back");
  await inside.wait();
  const accepting = accept(world.pool, b, made.id);
  const waited = await world.untilSomebodyWaits("row");
  await wait(320);
  await world.look.query("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
  release.open();
  await holding;
  const out = await accepting;
  const { status } = (await world.pool.query<{ status: string }>("SELECT status FROM talk_requests WHERE id = $1", [made.id])).rows[0]!;
  await world.look.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  check("run out AND switched off during the wait: conflict, stored as expired", waited && show(out) === show({ refused: "conflict" }) && status === "expired", `${show(out)} ${status}`);

  const counts = { call: 0, over: 0, error: 0 };
  const EDGE = 600;
  const last = async (round: number) => {
    const [p, q] = await world.people(2) as [Someone, Someone];
    const request = await create(world.pool, { by: p, to: q.id, ttlMs: 4 + (round % 40) * 0.5 }, "rev5");
    if (!("id" in request)) throw new Error("not made");
    try {
      if ("call" in await accept(world.pool, q, request.id)) counts.call++; else counts.over++;
    } catch { counts.error++; }
  };
  for (let round = 0; round < EDGE; round += 4) await Promise.all([0, 1, 2, 3].map((n) => last(round + n)));
  const loose = (await world.pool.query(`SELECT 1 FROM talk_requests r WHERE status = 'accepted'
    AND (closed_at >= expires_at OR NOT EXISTS (SELECT 1 FROM calls c WHERE c.talk_request_id = r.id AND c.accepted_at = r.closed_at))`)).rowCount;
  check(`${EDGE} accepts around the last moment: no error, both outcomes, call and request have one time`,
    counts.error === 0 && loose === 0 && counts.call > 20 && counts.over > 20, show(counts));
}

// Ruling 2: how long the sweep holds rows, and that it waits for nobody.
async function trialSweep(world: World): Promise<void> {
  console.log("\n(+) the sweep");
  while (await sweep(world.pool)) { /* what the other parts left */ }
  await world.pool.query("ANALYZE");
  const [target] = await world.people(1) as [Someone];
  const times: number[] = [];
  for (let round = 0; round < 20; round++) {
    const askers = await world.people(100);
    await world.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
      SELECT 'treq_' || substr(id, 6), 'practice', id, $2, 'en', 'practice_short', gen_random_uuid(), now() - interval '2 minutes', now() - interval '1 minute'
      FROM unnest($1::text[]) AS id`, [askers.map(({ id }) => id), target.id]);
    const started = performance.now();
    const ended = await sweep(world.pool);
    times.push(performance.now() - started);
    if (ended !== 100) throw new Error(`swept ${ended}`);
  }
  times.sort((x, y) => x - y);
  check("100 run-out rows in one pass, 20 passes", times.at(-1)! < 1000, `middle ${times[10]!.toFixed(1)} ms, longest ${times.at(-1)!.toFixed(1)} ms`);
  const [a, b] = await world.people(2) as [Someone, Someone];
  await world.seed(a, b);
  const [inside, release] = [gate(), gate()];
  const asking = create(world.pool, { by: a, to: b.id, beforeInsert: async () => { inside.open(); await release.wait(); } }, "rev5");
  await inside.wait();
  const started = performance.now();
  const ended = await sweep(world.pool);
  const took = performance.now() - started;
  release.open();
  check("beside a create that holds its rows the sweep does not wait", ended === 0 && took < 100 && "id" in await asking, `${took.toFixed(1)} ms`);
}

const world = await openWorld();
try {
  const parts = { sweep: trialSweep, a: trialA, b: trialB, long: trialLongHolder, c: trialC, accept: trialAccept };
  const chosen = process.argv.slice(2);
  for (const [name, trial] of Object.entries(parts)) {
    if (chosen.length && !chosen.includes(name)) continue;
    const started = performance.now();
    await trial(world);
    console.log(`     (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  }
  console.log("\nPostgreSQL's own refusals in the whole run:", show([...world.codes]));
} catch (error) {
  check("the trial ran to its end", false, error instanceof Error ? error.stack : String(error));
} finally {
  await world.close();
  console.log(failed() === 0 ? "ALL AS EXPECTED" : `${failed()} NOT AS EXPECTED`);
}
