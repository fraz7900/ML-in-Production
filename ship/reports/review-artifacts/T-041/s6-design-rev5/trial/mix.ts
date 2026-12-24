// Trial (d) of the brief: mixed rounds of creates, accepts, "not now", cancels and the sweep (prototype) beside the
// real block, closing, friend call, hang-up, must-end loop, ring sweep, room preparation and room clean-up of f96cd1d4.
// Usage: DEPLOY_ENV=test tsx trial/mix.ts <rev5|rev4|keys> <rounds>
import { createHash } from "node:crypto";

import { mustEndPasses } from "../server-copy/services/backend/src/calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls } from "../server-copy/services/backend/src/calls/routes.js";
import { retryRoomCleanup } from "../server-copy/services/backend/src/rooms/media.js";
import { accept, close, create, sweep, type Created, type Order } from "./requests.js";
import { check, failed, openWorld, type Someone, type World } from "./world.js";

const [order, rounds] = [(process.argv[2] ?? "rev5") as Order, Number(process.argv[3] ?? 300)];
// Small, so that the limits are reached all the time.
const LIMITS = { perDay: 3, perPerson: 1, openFor: 2, shownPerDay: 3 };
const PEOPLE = 7;
const FRIENDS_FOR_ROUNDS = 10;
const pick = <T>(all: readonly T[]): T => all[Math.floor(Math.random() * all.length)]!;
const shuffled = <T>(all: T[]): T[] => all.map((value) => [Math.random(), value] as const).sort((x, y) => x[0] - y[0]).map(([, value]) => value);
const tally = new Map<string, number>();
const count = (what: string) => tally.set(what, (tally.get(what) ?? 0) + 1);

// Each query names what must never be. The last two follow from the exact limits.
const NEVER: Record<string, string> = {
  "somebody in two calls": `SELECT 1 FROM calls x JOIN calls y ON x.id < y.id AND x.state IN ('ringing','accepted') AND y.state IN ('ringing','accepted')
    AND ARRAY[x.caller, x.callee] && ARRAY[y.caller, y.callee]`,
  "accepted without its call": `SELECT 1 FROM mine r LEFT JOIN calls c ON c.talk_request_id = r.id
    WHERE r.status = 'accepted' AND c.accepted_at IS DISTINCT FROM r.closed_at`,
  "open between blocked people": `SELECT 1 FROM mine r JOIN blocks b ON (b.blocker, b.target) IN ((r.requester, r.recipient), (r.recipient, r.requester))
    WHERE r.status = 'pending'`,
  "open with a closed account": "SELECT 1 FROM mine r JOIN accounts a ON a.id IN (r.requester, r.recipient) WHERE r.status = 'pending' AND a.status = 'closed'",
  "two open of one asker": "SELECT 1 FROM mine WHERE status = 'pending' GROUP BY requester HAVING count(*) > 1",
  "over the daily number of an asker": `SELECT 1 FROM mine GROUP BY requester HAVING count(*) > ${LIMITS.perDay}`,
  "over the daily number of a person asked": `SELECT 1 FROM mine WHERE NOT held GROUP BY recipient HAVING count(*) > ${LIMITS.shownPerDay}`,
  "over the open number of a person asked": `SELECT 1 FROM mine r WHERE NOT r.held AND (SELECT count(*) FROM mine s
      WHERE s.recipient = r.recipient AND NOT s.held AND s.id <> r.id AND s.created_at <= r.created_at AND s.expires_at > r.created_at
      AND (s.closed_at IS NULL OR s.closed_at > r.created_at)) >= ${LIMITS.openFor}`,
};
// Over the requests of this round's people only (`mine`): nobody else had a change in it.
const LOOK = `WITH mine AS MATERIALIZED (SELECT * FROM talk_requests WHERE requester = ANY($1) OR recipient = ANY($1))
  SELECT ${Object.values(NEVER).map((query, n) => `EXISTS (${query}) AS n${n}`).join(", ")}`;
async function violations(world: World, people: string[]): Promise<string[]> {
  const row = (await world.look.query<Record<string, boolean>>(LOOK, [people])).rows[0]!;
  return Object.keys(NEVER).filter((_name, n) => row[`n${n}`]);
}
// Before the next round: what this one left open, so that every round starts alike.
async function clear({ look }: World): Promise<void> {
  await look.query("UPDATE calls SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup' WHERE state = 'accepted' AND kind = 'practice'");
  await look.query("UPDATE talk_requests SET status = 'cancelled', closed_at = GREATEST(clock_timestamp(), created_at) WHERE status = 'pending'");
}

interface Friends { f: Someone; g: Someone; friendshipId: string }
async function friends({ calls, pool }: World): Promise<Friends> {
  const [f, g] = [await calls.person(), await calls.person()];
  await pool.query("UPDATE accounts SET profile_set = true, email_confirmed_at = now() WHERE id = ANY($1)", [[f.accountId, g.accountId]]);
  const as = (person: typeof f): Someone => ({ id: person.accountId, person, tokenHash: createHash("sha256").update(person.sessionToken).digest("hex") });
  return { f: as(f), g: as(g), friendshipId: await calls.enabled(f, g) };
}

async function round(world: World, pair: Friends, mustEnd: () => Promise<void>): Promise<string[]> {
  const { pool, calls, services } = world;
  const people = await world.people(PEOPLE);
  const everybody = [...people, pair.f, pair.g];
  const ask = async (by = pick(people), to = pick(everybody.filter((one) => one !== by))): Promise<[Created, Someone, Someone]> =>
    [await create(pool, { by, to: to.id, ttlMs: Math.random() < 0.3 ? 5 : 60_000, limits: LIMITS }, order), by, to];
  // The three old rows of finding 1281, in a random order of their ids.
  const [a, b, c] = people as [Someone, Someone, Someone];
  await Promise.all([world.seed(b, a), world.seed(c, b), world.seed(a, c)]);
  const count1 = (out: object) => { count(`create: ${"refused" in out ? String(out.refused) : (out as { held: boolean }).held ? "held" : "shown"}`); };
  const first = await Promise.allSettled([ask(a, b), ask(b, c), ask(c, a), ask(), ask(), ask(people[3], b), ask(people[4], b)]);
  const made = first.flatMap((out) => {
    if (out.status === "rejected") { count(`create: ${(out.reason as { code?: string }).code ?? String(out.reason)}`); return []; }
    count1(out.value[0]);
    return "id" in out.value[0] && !out.value[0].held ? [{ id: out.value[0].id, by: out.value[1], to: out.value[2] }] : [];
  });
  const word = (name: string, work: () => Promise<object>) => async () => {
    const out = await work();
    count(`${name}: ${"refused" in out ? String(out.refused) : "done"}`);
  };
  const route = (name: string, work: () => PromiseLike<{ statusCode: number }>) => async () => { count(`${name}: ${(await work()).statusCode}`); };
  const quiet = (name: string, work: () => Promise<unknown>) => async () => { await work(); count(`${name}: done`); };
  const hangUp = (who: Someone) => async () => {
    const live = (await pool.query<{ id: string }>("SELECT id FROM calls WHERE state = 'accepted' AND $1 IN (caller, callee)", [who.id])).rows[0];
    if (live) count(`hang-up: ${(await calls.action(who.person, live.id, "end")).statusCode}`);
  };
  const closing = await calls.closing(people[5]!.person);
  const jobs = shuffled<() => Promise<void>>([
    ...made.flatMap(({ id, by, to }) => [word("accept", () => accept(pool, to, id)), word("accept", () => accept(pool, to, id)),
      ...(Math.random() < 0.3 ? [word("cancel", () => close(pool, by, id, "cancelled"))] : []),
      ...(Math.random() < 0.3 ? [word("not now", () => close(pool, to, id, "declined"))] : [])]),
    ...Array.from({ length: 6 }, () => async () => { count1((await ask())[0]); }),
    route("block", () => calls.block(a.person, b.person)), route("block", () => calls.block(c.person, people[4]!.person)),
    route("closing", closing),
    async () => {
      const ring = await calls.send("POST", "/v1/calls", pair.f.person, { friendshipId: pair.friendshipId });
      count(`friend's call: ${ring.statusCode}`);
      if (ring.statusCode === 201) count(`friend's yes: ${(await calls.action(pair.g.person, ring.json<{ id: string }>().id, "accept")).statusCode}`);
    },
    quiet("sweep", () => sweep(pool)), quiet("sweep", () => sweep(pool)), quiet("ring sweep", () => expireRingingCalls(services)),
    quiet("must-end", mustEnd), quiet("rooms made", () => reconcileAcceptedCalls(services)), quiet("rooms cleaned", () => retryRoomCleanup(services)),
    hangUp(pick(everybody)), hangUp(pick(everybody)), hangUp(pair.f),
    quiet("suspended", () => pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [people[6]!.id])),
    route("sign-out", () => calls.send("DELETE", "/v1/session", people[3]!.person)),
  ]);
  for (const out of await Promise.allSettled(jobs.map((job) => job()))) {
    if (out.status === "rejected") count(`FAILED: ${(out.reason as { code?: string }).code ?? String(out.reason)}`);
  }
  for (const who of [pair.f, pair.g]) await hangUp(who)();
  const wrong = await violations(world, everybody.map(({ id }) => id));
  await clear(world);
  return wrong;
}

const world = await openWorld();
try {
  const mustEnd = mustEndPasses(world.services, new AbortController().signal);
  const seen = new Map<string, number>();
  let pair = await friends(world);
  const started = performance.now();
  for (let n = 1; n <= rounds; n++) {
    if (n % FRIENDS_FOR_ROUNDS === 0) pair = await friends(world);
    for (const name of await round(world, pair, mustEnd)) seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  console.log(`${order}: ${rounds} rounds in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  for (const [what, times] of [...tally].sort()) console.log("    ", what, times);
  console.log("     PostgreSQL's own refusals:", JSON.stringify([...world.codes]));
  check("no deadlock (40P01) and no statement ran out of time (57014)", !world.codes.has("40P01") && !world.codes.has("57014"));
  check("nothing failed, no 500, and no insert waited or met a row",
    ![...tally.keys()].some((what) => /FAILED|: 500|insert_met|create: \d{2}[P0-9]\d+/.test(what)));
  check("what must never be, looked at after every round", seen.size === 0, JSON.stringify([...seen]));
} catch (error) {
  check("the trial ran to its end", false, error instanceof Error ? error.stack : String(error));
} finally {
  await world.close();
  console.log(failed() === 0 ? "ALL AS EXPECTED" : `${failed()} NOT AS EXPECTED`);
}
