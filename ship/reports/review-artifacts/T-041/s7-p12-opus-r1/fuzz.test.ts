// Review of T-041 S7 P10c: the real runtime of the asked person, two requests, random covers one after the other and at
// once. Dead: the server ends both at their end and says nothing. Alive: it never ends them.
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import { req } from "../test-support/askHarness";
import { elapse, FakeClock, ME, settle } from "../test-support/callFakes";
import { FRIEND } from "../test-support/fixtures";

jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

const A = req({ requester: FRIEND, recipient: ME });
const LENGTH = Date.parse(A.expiresAt) - Date.parse(A.createdAt);
const B = { ...A, id: `treq_${"U".repeat(22)}` as typeof A.id };
const LATENCY = 300;

function random(seed: number) {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
}

async function run(seed: number, alive: boolean) {
  const rnd = random(seed + 1);
  const clock = new FakeClock();
  const t0 = clock.now();
  const bus = new EventBus();
  const over = () => !alive && clock.now() - t0 >= LENGTH;
  let network = true;
  const reply = <T>(make: () => T): Promise<T> =>
    new Promise((resolve, reject) => {
      const ok = network;
      const value = ok ? make() : null;
      clock.setTimer(() => (ok ? resolve(value as T) : reject(new ApiError("unreachable" as never, 0))), LATENCY);
    });
  const of = (r: typeof A) => (over() ? ({ ...r, status: "closed" } as unknown as typeof A) : r);
  const runtime = createAnswerRuntime({
    api: { list: () => reply(() => (over() ? [] : [A, B])), one: (id: string) => reply(() => of(id === B.id ? B : A)), act: () => new Promise(() => undefined) } as never,
    calls: { accept: () => new Promise(() => undefined), get: () => new Promise(() => undefined), end: () => Promise.resolve() } as never,
    bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }),
    subscribeBlocks: () => () => undefined,
  });
  await settle();
  let panel = false;
  let slot = "free";
  const log: string[] = [];
  let before: string | null = null;
  const faults: string[] = [];
  const look = (what: string) => {
    const at = clock.now() - t0;
    const card = panel ? null : runtime.snapshot().card?.id ?? null;
    log.push(`${at} ${what} ${card === null ? "-" : card === A.id ? "A" : "B"}`);
    if (card !== null && card !== before && !alive && at > LENGTH + LATENCY) faults.push(`${what} at ${at}`);
    before = card;
  };
  const flip = [
    () => { panel = !panel; if (process.env.UNTOLD !== "1") runtime.covered(panel); look(`panel ${panel}`); },
    () => { slot = slot === "free" ? "ringing" : "free"; runtime.callSlot(slot as never); look(slot); },
    () => { slot = slot === "talking" ? "free" : "talking"; runtime.callSlot(slot as never); look(slot); },
    () => { runtime.foreground(); look("front"); },
    () => { runtime.online(); look("online"); },
    () => { const s = runtime.snapshot(); if (!panel && s.card) { runtime.yes(s.card.id); runtime.cancel(); look("yes, cancel"); } },
    () => { network = !network; look(`network ${network}`); },
  ];
  const step = async (ms: number) => { for (let t = 0; t < ms; t += 100) { await elapse(clock, 100); look("."); } };
  while (clock.now() - t0 < 100_000) {
    await step(Math.floor(rnd() * 80) * 100);
    flip[Math.floor(rnd() * flip.length)]!();
    await settle();
    look("settled");
  }
  // Everything is taken away again and the phone is online: a living request must be seen.
  network = true;
  if (panel) flip[0]!();
  slot = "free";
  runtime.callSlot("free");
  runtime.online();
  const left = clock.now();
  await step(12_000);
  const s = runtime.snapshot();
  const shown = s.card !== null || s.answering !== null;
  runtime.close();
  return { faults, shown, log, left };
}

it.each([[false], [true]])("300 random runs, the requests live on: %s", async (alive) => {
  const bad: unknown[] = [];
  let shown = 0;
  let visibleAfterEnd = 0;
  for (let seed = 0; seed < 300; seed += 1) {
    const r = await run(seed, alive);
    if (r.shown) shown += 1;
    else if (alive && r.log.filter((l) => l.includes("yes, cancel")).length < 2) bad.push({ seed, notShown: true, log: r.log.filter((l) => !l.includes(" . ")).slice(-30) });
    if (r.log.some((line) => Number(line.split(" ")[0]) > LENGTH && !line.endsWith("-"))) visibleAfterEnd += 1;
    if (r.faults.length > 0) bad.push({ seed, faults: r.faults.slice(0, 3), log: r.log.filter((l) => !l.includes(" . ")).slice(-30) });
  }
  process.stdout.write(`${JSON.stringify({ alive, shown, visibleAfterEnd, bad: bad.length, first: bad[0] ?? null })}\n`);
  expect(bad).toEqual([]);
}, 600_000);
