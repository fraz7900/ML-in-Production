// REVIEW T-041 S5a, point 2. A block (one server instance, its own connections) beside every other writer of the call (another
// instance). Both forced orders behind a held call row, then free rounds. RUN=ordinary uses the blocker's hang-up/cancel/decline
// in the block's place, so that the other person's replies can be compared.
import { randomUUID } from "node:crypto";

import { reconcileAcceptedCalls, expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { PairLockScenario, type Role, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import { roomStub } from "../../projects/yaarian/services/backend/src/test-room-media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
interface Live { callId: string; blocker: User; other: User; callerIsBlocker: boolean; ringing: boolean; friendshipId?: string }
interface Writer {
  setup: () => Promise<Live>;
  run: (live: Live) => Promise<string>;
  forced?: false;
}
const FREE_ROUNDS = 12;
const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];
const RUN = process.env.RUN === "ordinary" ? "ordinary" : "block";

let suite: Suite;
let s: PairLockScenario;
let blockRole: Role;
let writeRole: Role;
let deadlocks = 0;
const stub = roomStub();
const people = new Map<string, string[]>();
const media = { ...stub.media, participants: async (id: string) => (people.get(id) ?? []).map((identity) => ({ identity, sid: `PA_${identity}` })) };
const events: Array<{ accounts: string[]; body: { type: string; callId?: string; reason?: string } }> = [];

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 }, media);
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const event = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
    events.push({ accounts: args[0], body: args[1] as never });
    return event.apply(this, args);
  });
  s.role("setup");
  blockRole = s.role("block");
  writeRole = s.role("write");
  for (const { pool } of [blockRole, writeRole]) {
    pool.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
    });
  }
});
afterAll(async () => { await s?.finish(); await suite?.close(); vi.restoreAllMocks(); });

const services = () => ({ pool: writeRole.pool, config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, media,
  delivery: new Delivery(undefined), warnRoomCleanup: () => undefined, warnOccupancy: () => undefined, notice: { mark: () => undefined } }) as never;
const act = async (role: Role, callId: string, user: User, action: string) => {
  const reply = await s.send(role, "POST", `/v1/calls/${callId}/actions`, user, { callId, action });
  return `${reply.statusCode} ${(reply.json() as { state?: string; error?: string }).state ?? (reply.json() as { error?: string }).error}`;
};

async function friend(accepted: boolean, callerIsBlocker: boolean): Promise<Live> {
  const [caller, callee] = await s.users(2) as [User, User];
  const friendshipId = await s.callEnabled(caller, callee);
  const reply = await s.send(s.role("setup"), "POST", "/v1/calls", caller, { friendshipId });
  if (reply.statusCode !== 201) throw new Error(`ring ${reply.statusCode} ${reply.body}`);
  const callId = (reply.json() as { id: string }).id;
  if (accepted) await act(s.role("setup"), callId, callee, "accept");
  return { callId, friendshipId, ringing: !accepted, callerIsBlocker, blocker: callerIsBlocker ? caller : callee, other: callerIsBlocker ? callee : caller };
}
async function practice(callerIsBlocker: boolean, options: object = {}): Promise<Live> {
  const [caller, callee] = await s.users(2) as [User, User];
  const sid = `RM_${randomUUID()}`;
  const nonce = `room_${randomUUID()}`;
  const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { roomReadyAt: new Date(), roomNonce: nonce, roomSid: sid, ...options });
  stub.rooms.set(callId, { nonce, sid });
  return { callId, ringing: false, callerIsBlocker, blocker: callerIsBlocker ? caller : callee, other: callerIsBlocker ? callee : caller };
}

const occupancies = new Map<string, () => Promise<string>>();
const writers: Record<string, Writer> = {
  "the other person's hang-up, friend": { setup: () => friend(true, true), run: ({ callId, other }) => act(writeRole, callId, other, "end") },
  "the other person's hang-up, practice": { setup: () => practice(false), run: ({ callId, other }) => act(writeRole, callId, other, "end") },
  "the blocker's own hang-up on a second device": { setup: () => practice(true), run: ({ callId, blocker }) => act(writeRole, callId, blocker, "end") },
  "the callee's accept": { setup: () => friend(false, true), run: ({ callId, other }) => act(writeRole, callId, other, "accept") },
  "the callee's decline": { setup: () => friend(false, true), run: ({ callId, other }) => act(writeRole, callId, other, "decline") },
  "the caller's cancel": { setup: () => friend(false, false), run: ({ callId, other }) => act(writeRole, callId, other, "cancel") },
  "a block from the other side, ringing": { setup: () => friend(false, true),
    run: async ({ blocker, other }) => String((await s.send(writeRole, "POST", "/v1/blocks", other, { accountId: blocker.accountId })).statusCode) },
  "a block from the other side, practice": { setup: () => practice(true),
    run: async ({ blocker, other }) => String((await s.send(writeRole, "POST", "/v1/blocks", other, { accountId: blocker.accountId })).statusCode) },
  "the same block sent twice": { setup: () => friend(true, true),
    run: async ({ blocker, other }) => String((await s.send(writeRole, "POST", "/v1/blocks", blocker, { accountId: other.accountId })).statusCode) },
  "the ring sweep": { forced: false, setup: async () => {
    const live = await friend(false, true);
    await suite.pool.query("UPDATE calls SET created_at = created_at - interval '2 min', ring_expires_at = ring_expires_at - interval '2 min' WHERE id = $1", [live.callId]);
    return live;
  }, run: async () => { await expireRingingCalls(services()); return "swept"; } },
  "the maintenance pass on a call past its end": { setup: () => practice(true, { createdAt: new Date(Date.now() - 1_800_000), acceptedAt: new Date(Date.now() - 1_799_000),
    plannedEndAt: new Date(Date.now() - 50) }), run: async () => { await reconcileAcceptedCalls(services()); return "passed"; } },
  "the 30-second loop": { setup: async () => {
    const live = await friend(true, false);
    people.set(live.callId, ["cp_one"]);
    let time = 0;
    const occupancy = createOccupancy();
    for (; time < 30_000; time += 3_000) await occupancy.pass(services(), () => time);
    occupancies.set(live.callId, async () => { await occupancy.pass(services(), () => time); return "looked"; });
    return live;
  }, run: ({ callId }) => occupancies.get(callId)!() },
  "the clean-up repairing a stale room": { setup: async () => {
    const live = await friend(true, true);
    const sid = `RM_${randomUUID()}`;
    stub.rooms.set(live.callId, { nonce: `room_${randomUUID()}`, sid });
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1,$2)", [live.callId, sid]);
    return live;
  }, run: async () => { await retryRoomCleanup(services()); return "cleaned"; } },
  "the other person's consent switched off": { setup: () => friend(false, true), run: async ({ friendshipId, other }) =>
    String((await s.send(writeRole, "PUT", `/v1/friendships/${friendshipId}/call-consent`, other, { friendshipId, enabled: false })).statusCode) },
  "the other person's token request": { setup: () => friend(true, false), run: async ({ callId, other }) => {
    const reply = await s.send(writeRole, "POST", `/v1/calls/${callId}/token`, other);
    return `${reply.statusCode} ${(reply.json() as { error?: string }).error ?? "token"}`;
  } },
  "the other person's new call to the blocker": { setup: () => friend(false, false), run: async ({ friendshipId, other }) =>
    String((await s.send(writeRole, "POST", "/v1/calls", other, { friendshipId })).statusCode) },
};

async function ending(live: Live): Promise<string> {
  if (RUN === "ordinary") return act(blockRole, live.callId, live.blocker, live.ringing ? (live.callerIsBlocker ? "cancel" : "decline") : "end");
  return String((await s.send(blockRole, "POST", "/v1/blocks", live.blocker, { accountId: live.other.accountId })).statusCode);
}

async function check(live: Live, order: string) {
  const { rows: [row] } = await suite.pool.query("SELECT state, end_kind, kind FROM calls WHERE id = $1", [live.callId]);
  const mine = () => events.filter(({ body }) => body.callId === live.callId && ENDS.includes(body.type));
  await s.until("two end events", async () => mine().length >= 2);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const got = mine();
  expect(got.flatMap((event) => event.accounts).sort(), order).toEqual([live.blocker.accountId, live.other.accountId].sort());
  const shapes = new Set(got.map(({ body }) => body.reason ? `${body.type}/${body.reason}` : body.type));
  expect(shapes.size, order).toBe(1);
  const shape = [...shapes][0]!;
  expect(shape.startsWith(`call.${row.state}`), `${order}: ${shape} for ${row.state}`).toBe(true);
  if (RUN === "block") {
    expect((await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [live.blocker.accountId, live.other.accountId])).rowCount, order).toBe(1);
  }
  if (RUN === "block") expect((await suite.pool.query("SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND ($1 IN (caller, callee) AND $2 IN (caller, callee))",
    [live.blocker.accountId, live.other.accountId])).rowCount, `${order}: a live call is left`).toBe(0);
  return `${shape}${row.kind === "practice" ? ` ${row.end_kind}` : ""}`;
}

describe.each(Object.entries(writers))("%s", (name, writer) => {
  test("one end, one event for each person, no deadlock", async () => {
    const seen = new Map<string, number>();
    const note = (order: string, block: string, other: string, shape: string) => {
      const key = `${order}: ${RUN} ${block}, other ${other} -> ${shape}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    };
    if (writer.forced !== false) {
      for (const first of ["ending", "writer"] as const) {
        const live = await writer.setup();
        const gate = await suite.pool.connect();
        try {
          await gate.query("BEGIN");
          await gate.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [live.callId]);
          const start = { ending: () => s.start(() => ending(live)), writer: () => s.start(() => writer.run(live)) };
          const role = { ending: blockRole, writer: writeRole };
          const one = start[first]();
          let reached = true;
          await s.until("the first waits", async () => one.done || (await s.blockedBackends(role[first])).length > 0);
          reached = !one.done;
          const second = first === "ending" ? "writer" : "ending";
          const two = start[second]();
          await s.until("the second waits", async () => two.done || (await s.blockedBackends(role[second])).length > 0);
          const waited = !two.done;
          await gate.query("COMMIT");
          const [a, b] = await Promise.all([one.promise, two.promise]);
          const [blockReply, otherReply] = first === "ending" ? [a, b] : [b, a];
          const order = `${first} first${reached ? "" : " (did not wait)"}${waited ? "" : " (second did not wait)"}`;
          note(order, blockReply, otherReply, await check(live, order));
        } finally {
          await gate.query("ROLLBACK");
          gate.release();
        }
      }
    }
    for (let round = 0; round < FREE_ROUNDS; round++) {
      const live = await writer.setup();
      const delay = (round % 6) * 2;
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const [blockReply, otherReply] = await Promise.all([
        (async () => { if (round < 6) await wait(delay); return ending(live); })(),
        (async () => { if (round >= 6) await wait(delay); return writer.run(live); })(),
      ]);
      note("free", blockReply, otherReply, await check(live, `free ${round}`));
    }
    process.stdout.write(`\n## ${name}\n${[...seen].map(([key, count]) => `${count}x ${key}`).join("\n")}\n`);
    expect(deadlocks).toBe(0);
  });
});
