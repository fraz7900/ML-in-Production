/**
 * The real recordCall with my own stand-ins, over clocks that are set and a computer that sleeps, at every moment, also
 * after Ctrl-C and with a cable out. `steady` is the recorder's clock; wall and phones are functions of it.
 */
import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.js";

export const EPOCH = 1_766_500_000_000;
const UID = 10_234;
const STOP = 45_000;

function virtualTime() {
  let now = 0;
  let waiting: Array<{ at: number; go: () => void }> = [];
  const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
    if (signal?.aborted) return done();
    const entry = { at: now + ms, go: () => { signal?.removeEventListener("abort", cut); done(); } };
    const cut = () => { waiting = waiting.filter((other) => other !== entry); done(); };
    signal?.addEventListener("abort", cut, { once: true });
    waiting.push(entry);
  });
  const advance = async (to: number, until: () => boolean = () => false) => {
    while (!until()) {
      await new Promise((done) => setImmediate(done));
      let next: { at: number; go: () => void } | undefined;
      for (const w of waiting) if (!next || w.at < next.at) next = w;
      if (!next || next.at > to) break;
      waiting.splice(waiting.indexOf(next), 1);
      now = Math.max(now, next.at);
      next.go();
    }
    if (!until()) now = Math.max(now, to);
  };
  return { now: () => now, sleep, advance };
}

export interface World {
  wall?: (steady: number) => number;
  /** How far phone 1 (and 2) is ahead of the steady clock. */
  ahead?: (steady: number, phone: number) => number;
  out?: [number, number];
  date?: (steady: number, phone: number) => number;
  every?: number;
}

export async function record({ wall = () => 0, ahead = () => 0, out, date = () => 40, every = 700 }: World) {
  const v = virtualTime();
  const said: Array<[number, string]> = [];
  const writes: string[] = [];
  const gone = (i: number) => i === 0 && out !== undefined && v.now() >= out[0] && v.now() < out[1];
  const log = Array.from({ length: Math.floor((STOP + 200) / every) }, (_, k) => 300 + k * every);
  const deps: RecordDeps = {
    now: v.now, wallMs: () => EPOCH + v.now() + wall(v.now()), sleep: v.sleep, commit: () => "abc", dir: "/r", write: (_p, text) => void writes.push(text),
    follow: (_adb, args, onLine) => {
      const i = Number(args[1]);
      const since = Number(args[args.indexOf("-T") + 1]) * 1000;
      const stop = new AbortController();
      const sent = new Set<number>();
      const done = (async () => {
        while (!stop.signal.aborted && !gone(i)) {
          for (const [k, at] of log.entries()) {
            const stamp = EPOCH + at + ahead(at, i);
            if (sent.has(k) || at > v.now() || stamp < since) continue;
            sent.add(k);
            onLine(` ${(stamp / 1000).toFixed(6)} ${UID}  1  2 I ReactNativeJS: YHARNESS1 {"v":1,"n":${k + 1},"t":${at},"k":"tap","c":1,"b":"hear"}`);
          }
          await v.sleep(50, stop.signal);
        }
      })();
      return { done, stop: () => stop.abort() };
    },
    openDatabase: async () => ({ query: async () => (await v.sleep(5), [{ blocks: 0, state: "accepted", created_at: new Date(EPOCH + 5_000), accepted_at: new Date(EPOCH + 7_000) }]), end: async () => {} }),
  };
  const stop = new AbortController();
  const execAdb = async (_adb: string, args: string[], limitMs = 60_000) => {
    const i = Number(args[1]);
    const words = args.slice(2).join(" ");
    const no = { ok: false, stdout: "", stderr: "", code: 1 };
    if (gone(i)) return (await v.sleep(20), no);
    const takes = words.includes("date") ? date(v.now(), i) : words.includes("dumpsys") ? 300 : 40;
    if (takes >= limitMs) return (await v.sleep(limitMs), { ...no, timedOut: true });
    await v.sleep(takes / 2);
    if (gone(i)) return no;
    let stdout = "device\n";
    if (words.includes("date")) stdout = `${((EPOCH + v.now() + ahead(v.now(), i)) / 1000).toFixed(9)}\n`;
    if (words.includes("pm list")) stdout = `package:com.anonymous.yaarian uid:${UID}\n`;
    if (words === "reverse --list") stdout = "x tcp:3000 tcp:4000\nx tcp:8081 tcp:8081\nx tcp:17880 tcp:17880\nx tcp:17881 tcp:17881\n";
    if (words.includes("dumpsys")) stdout = "- Actual mode = MODE_NORMAL\nRecordActivityMonitor dump time: now\n\nnext\n";
    await v.sleep(takes / 2);
    return { ok: true, stdout, stderr: "", code: 0 };
  };
  let back = false;
  const done = recordCall({
    proof: "b", adb: "adb", execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal, database: "d",
    launched: new Map([["0", -500], ["1", -500]]), say: (line) => void said.push([v.now(), line]),
    phones: [0, 1].map((i) => ({ index: (i + 1) as 1 | 2, serial: String(i), androidVersion: "14", apiLevel: "34", abi: "x" })),
  }, deps).then(() => { back = true; });
  await v.advance(STOP);
  stop.abort();
  await v.advance(STOP + 60_000, () => back);
  if (!back) throw new Error("did not come back");
  await done;
  const text = writes.at(-1)!;
  const file = JSON.parse(text);
  // Wrong: the time of a line does not hold the true moment (its `t` here).
  let worst = 0;
  let timed = 0;
  for (const phone of file.phones) for (const { at, line } of phone.lines) {
    if (!at) continue;
    timed += 1;
    worst = Math.max(worst, at.from * 1000 - line.t - 1, line.t - at.to * 1000 - 1);
  }
  // Any time left in a line, a dump or a server fact.
  const left = file.disturbed ? [...file.phones.flatMap((p: { lines: object[]; dumps: object[] }) => [...p.lines, ...p.dumps]), ...file.server.changes, ...file.server.changes.flatMap((c: { calls: object[] }) => c.calls), file.server]
    .some((fact) => ["from", "to", "stamp", "arrived", "lastRead", "createdWall", "acceptedWall"].some((key) => key in fact) || ("at" in fact && fact.at !== null)) : false;
  return { file, reason: file.disturbed?.reason as string | undefined, between: file.disturbed?.between, worst, timed, left, said, came: v.now() };
}

const step = (at: number, by: number) => (steady: number) => (steady >= at ? by : 0);

async function sweep(name: string, make: (at: number) => World, by = 500, to = STOP + 500) {
  const counts = new Map<string, number>();
  const missed: number[] = [];
  let [wrong, left, late, runs, worstCase] = [0, 0, 0, 0, ""];
  for (let at = 137; at <= to; at += by) {
    const r = await record(make(at));
    runs += 1;
    counts.set(r.reason ?? "-", (counts.get(r.reason ?? "-") ?? 0) + 1);
    if (!r.reason) missed.push(at);
    if (r.worst > wrong) { wrong = r.worst; worstCase = ` (set at ${at})`; }
    if (r.left) left += 1;
    const told = r.said.find(([, line]) => line.includes("does not count"));
    if (r.reason && told && at < STOP) late = Math.max(late, told[0] - at);
    if (r.reason && !r.said.at(-1)![1].startsWith("This attempt does not count")) left += 1000;
  }
  console.log(`${name}: ${runs} runs, ${JSON.stringify(Object.fromEntries(counts))}, told at the latest after ${(late / 1000).toFixed(1)} s, wrong time by ${Math.round(wrong)} ms${worstCase}, a time left in ${left}${missed.length ? `, not noticed at ${missed.length > 8 ? `${missed.slice(0, 4)} ... ${missed.slice(-4)}` : missed}` : ""}`);
}

if (process.argv[1]?.endsWith("sweep.ts")) {
  const part = process.argv[2];
  if (part === "phone") {
    for (const by of [200, 1_000, 3_000]) for (const sign of [-1, 1]) {
      const set = (at: number) => ({ ahead: (s: number, i: number) => (i === 0 ? step(at, sign * by)(s) : 0) });
      await sweep(`phone 1 set by ${sign * by} ms`, set);
      await sweep(`  the same, cable out 20 to 32 s`, (at) => ({ ...set(at), out: [20_000, 32_000] }), 1_000);
      await sweep(`  the same, cable out from 38 s to the end`, (at) => ({ ...set(at), out: [38_000, 999_000] }), 1_000);
      await sweep(`  the same, slow answers (0.8 s)`, (at) => ({ ...set(at), date: () => 800 }), 1_000);
    }
  } else {
    for (const by of [-3_000, -1_200, -900, -200, 200, 900, 1_200, 3_000]) await sweep(`computer's clock set by ${by} ms`, (at) => ({ wall: step(at, by) }), 700);
    for (const by of [400, 900, 1_100, 3_000, 30_000]) {
      await sweep(`computer asleep for ${by} ms`, (at) => ({ wall: step(at, by), ahead: (s) => step(at, by)(s) }), 700);
      await sweep(`  the same where both of its clocks stand still and the wall clock is put right 8 s later`, (at) => ({ wall: step(at + 8_000, by), ahead: (s) => step(at, by)(s) }), 1_400);
    }
    // Calm runs with slow and uneven answers, a drift of 500 millionths either way, and a wall clock that is put right slowly.
    let [alarms, wrong, timed, runs] = [0, 0, 0, 0];
    for (let k = 0; k < 150; k++) {
      let seed = k * 7919 + 13;
      const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
      const rate = (random() < 0.5 ? -1 : 1) * 0.0005;
      const r = await record({
        ahead: (s, i) => (i ? 90_000 : -4_000) + s * (i ? rate : -rate), date: () => 10 + random() ** 4 * 4_800, wall: (s) => s * 0.0008,
        ...(random() < 0.4 ? { out: [5_000 + random() * 20_000, 26_000 + random() * 15_000] as [number, number] } : {}),
      });
      runs += 1;
      if (r.reason) alarms += 1;
      wrong = Math.max(wrong, r.worst);
      timed += r.timed;
    }
    console.log(`calm: ${runs} runs, ${alarms} said to be disturbed, ${timed} lines with a time, wrong by at most ${wrong} ms`);
  }
}
