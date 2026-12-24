// Reviewer's simulation: the real machine, a runtime that follows the texts to the letter, a model of the server's rules
// (create, list, one, cancel, end, sweep, 30-second loop), a lossy network, a second phone, a friend's ring, a jumping clock.
// Usage: tsx sim.ts <first seed> <runs> [literal|answered] [jump] [trace]
import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState } from "../../projects/yaarian/apps/mobile/src/practice/askMachine";

const [first, runs, mode, ...flags] = process.argv.slice(2);
const literal = mode === "literal"; // a join that gets no token and no 403 is answered with nothing (the texts name only two answers)
const jump = flags.includes("jump");
const trace = flags.includes("trace");

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ME = `acct_${"A".repeat(22)}`;
const PEOPLE = [`acct_${"B".repeat(22)}`, `acct_${"C".repeat(22)}`];

interface Row { id: string; key: string; phone: 1 | 2; to: string; from: string; promptId: string; status: string; created: number; callId?: string; callLive: boolean; joined: boolean; accepted: number }
const found = new Map<string, { n: number; seed: number; note: string }>();

function simulate(seed: number): void {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const report = (what: string, note = "") => {
    const old = found.get(what);
    found.set(what, { n: (old?.n ?? 0) + 1, seed: old?.seed ?? seed, note: old?.note ?? note });
    if (trace) console.log(`!! ${what} ${note}`);
  };
  let now = 0;
  let skew = 0;
  let up = true;
  let busy503 = 0;
  const queue: { at: number; n: number; run: () => void }[] = [];
  let order = 0;
  const plan = (delay: number, run: () => void) => { queue.push({ at: Math.round(now + delay), n: order++, run }); };
  const rows: Row[] = [];
  const timers = new Map<string, number>();
  let state: AskState = ASK_IDLE(ME as never);
  const known = new Set<string>(); // every id this run was ever told of, by any reply, list or event
  let knownAtTap = new Set<string>();
  const joins = new Map<string, number>();
  const ends = new Map<string, number>();
  const posts: number[] = [];
  let lastKey = "";
  let keyNumber = 0;
  const byUser = new Set<string>();
  let endInFlight = 0;

  const view = (row: Row) => ({
    id: row.id, kind: "practice", requester: row.from, recipient: row.to, language: "ur", promptId: row.promptId, status: row.status,
    createdAt: new Date(1e12 + row.created).toISOString(), expiresAt: new Date(1e12 + row.created + 60_000).toISOString(),
    ...(row.status === "accepted" ? { callId: row.callId } : {}),
  });
  const tell = (row: Row) => {
    const seen = view(row);
    plan(20 + r() * 300, () => { if (up && r() > 0.3) give({ type: "event", request: seen } as never); });
  };
  const sweep = () => {
    for (const row of rows) {
      if (row.status === "pending" && now - row.created >= 60_000) { row.status = "closed"; tell(row); }
      if (row.callLive && !row.joined && now - row.accepted > 30_000) {
        row.callLive = false;
        if (row.phone === 1 && row.from === ME && !ends.has(row.id)) report(`a yes neither joined nor ended: phase ${state.phase}${state.leaving ? ", still leaving" : ""}, phone ${state.slot}, network ${up ? "up" : "down"}${joins.has(row.id) ? ", join was sent" : ""}`);
      }
    }
  };
  const open = () => rows.find((x) => x.from === ME && x.status === "pending");
  const make = (phone: 1 | 2, from: string, to: string, promptId: string, key: string): Row => {
    const row: Row = { id: `treq_${String(rows.length).padStart(22, "0")}`, key, phone, from, to, promptId, status: "pending", created: now, callLive: false, joined: false, accepted: 0 };
    rows.push(row);
    const act = r();
    if (act < 0.65) plan(500 + r() * 50_000, () => {
      if (row.status !== "pending") return;
      if (act < 0.45 && !rows.some((x) => x.callLive)) {
        row.status = "accepted"; row.callId = `call_${row.id.slice(5)}`; row.callLive = true; row.accepted = now;
        if (phone === 2) row.joined = true;
      } else row.status = "closed";
      tell(row);
    });
    return row;
  };
  // One HTTP request: may be lost before the server, or its answer may be lost.
  const http = (serve: () => { ok?: unknown; kind?: string }, done: (answer: { ok?: unknown; kind?: string }) => void) => {
    const there = 20 + r() * 200;
    const slow = r() < 0.04 ? 11_000 : 0;
    if (!up) { plan(r() < 0.5 ? 50 : 10_000, () => done({ kind: "no_answer" })); return; }
    plan(there, () => {
      const answer = now < busy503 ? { kind: "server" } : serve();
      const back = 20 + r() * 200 + slow;
      if (!up || slow > 0) { plan(10_000 - there, () => done({ kind: "no_answer" })); return; }
      plan(back, () => done(up ? answer : { kind: "no_answer" }));
    });
  };
  const learn = (request: { id: string }) => known.add(request.id);
  const act = (effect: AskEffect) => {
    switch (effect.type) {
      case "setTimer": {
        const n = (timers.get(effect.timer) ?? 0) + 1;
        timers.set(effect.timer, n);
        plan(effect.delayMs, () => { if (timers.get(effect.timer) === n) give({ type: "timer", timer: effect.timer }); });
        break;
      }
      case "post": {
        const { idempotencyKey: key, to, promptId } = effect.body;
        posts.push(now);
        if (posts.filter((at) => now - at < 60_000).length > 6) report("more than 6 creates a minute");
        if (key !== lastKey) {
          if (lastKey !== "" && rows.some((x) => x.key === lastKey && x.status === "pending")) report("new key while the old key's request is open");
          lastKey = key;
        }
        if (endInFlight > 0) report("post goes out while an End of this run has no answer yet");
        http(() => {
          const same = rows.find((x) => x.key === key);
          if (same) return { ok: view(same) };
          if (rows.some((x) => x.callLive && (x.from === ME))) return { kind: "conflict", ok: undefined };
          if (open() || rows.some((x) => x.from === to && x.status === "pending")) return { kind: "conflict" };
          if (r() < 0.05) return { kind: "rate_limited" };
          return { ok: view(make(1, ME, to, promptId, key)) };
        }, (a) => {
          if (a.ok) { give({ type: "reply", of: "create", request: a.ok } as never); learn(a.ok as never); }
          else give({ type: "failed", of: "create", failure: { kind: a.kind } } as never);
        });
        break;
      }
      case "readList":
        http(() => ({ ok: rows.filter((x) => x.status === "pending" || x.callLive).map(view) }), (a) => {
          if (a.ok) { give({ type: "list", requests: a.ok } as never); (a.ok as { id: string }[]).forEach(learn); }
          else give({ type: "failed", of: "list", failure: { kind: a.kind } } as never);
        });
        break;
      case "readOne": {
        if (typeof effect.requestId !== "string") { report("readOne without an id"); plan(1, () => give({ type: "failed", of: "read", failure: { kind: "failed" } } as never)); break; }
        const id = effect.requestId;
        http(() => ({ ok: view(rows.find((x) => x.id === id)!) }), (a) => give((a.ok ? { type: "reply", of: "read", request: a.ok }
          : { type: "failed", of: "read", failure: { kind: a.kind } }) as never));
        break;
      }
      case "cancelRequest": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        if (row.phone === 2 && !byUser.has(row.id)) report(`other phone's request cancelled, ${knownAtTap.has(row.id) ? "id KNOWN before the tap" : "id not known before the tap (accepted limit)"}`);
        http(() => {
          if (row.status === "pending") { row.status = "cancelled"; tell(row); }
          return row.status === "cancelled" ? { ok: view(row) } : { kind: "conflict" };
        }, (a) => give((a.ok ? { type: "reply", of: "cancel", request: a.ok } : { type: "failed", of: "cancel", failure: { kind: a.kind } }) as never));
        break;
      }
      case "endCall": {
        const row = rows.find((x) => x.callId === effect.callId)!;
        ends.set(row.id, (ends.get(row.id) ?? 0) + 1);
        if (ends.get(row.id)! > 1) report("two Ends for one call");
        if (row.phone === 2) report(`other phone's call ended, ${knownAtTap.has(row.id) ? "id KNOWN before the tap" : "id not known before the tap (accepted limit)"}`);
        endInFlight += 1;
        http(() => { row.callLive = false; return { ok: 1 }; }, () => { endInFlight -= 1; });
        break;
      }
      case "join": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        joins.set(row.id, (joins.get(row.id) ?? 0) + 1);
        if (joins.get(row.id)! > 1) report("two joins for one request");
        if (ends.has(row.id)) report("join after this run had ended the call");
        if (row.phone === 2) report(`other phone's call joined, ${knownAtTap.has(row.id) ? "id KNOWN before the tap" : "id not known before the tap (accepted limit)"}`);
        http(() => (row.callLive ? { ok: 1 } : { kind: "refused" }), (a) => {
          if (a.ok) { row.joined = true; give({ type: "joined", callId: effect.callId }); plan(3_000, () => { row.callLive = false; }); }
          else if (a.kind === "refused" || !literal) give({ type: "joinRefused", callId: effect.callId });
        });
        break;
      }
    }
  };
  function give(input: AskInput extends infer I ? (I extends AskInput ? Omit<I, "now"> : never) : never): void {
    const before = state;
    let step;
    try { step = next(state, { ...input, now: 1e12 + now + skew } as AskInput); } catch (error) { report("the machine threw", String(error)); return; }
    state = step.state;
    if (trace) console.log((now / 1000).toFixed(2), JSON.stringify(input).slice(0, 170), "->", state.phase, state.leaving ? `leaving:${state.leaving.id}` : "", JSON.stringify(step.effects).slice(0, 200));
    if (state.phase === "notSent" && before.phase !== "notSent" && rows.some((x) => x.key === lastKey && (x.status === "pending" || x.callLive))) report("'not sent' although the request is open or accepted");
    if (state.phase === "refused" && before.phase !== "refused" && rows.some((x) => x.key === lastKey && (x.status === "pending" || x.callLive))) report(`refused(${state.refusal}) although this tap's request is open or accepted`);
    if (state.phase === "refused" && state.refusal === "conflict" && before.phase === "unsure" && !rows.some((x) => x.callLive && x.phone === 2)) report("'You may be in a call on another device' and there is no other device");
    if (state.phase === "waiting" && before.phase !== "waiting" && input.type !== "reply" && input.type !== "list") report("waiting without 201, 200 or list");
    if (before.phase === "none" && ["waiting", "joining", "noCall", "notSent"].includes(state.phase)) report(`from none to ${state.phase}`);
    step.effects.forEach(act);
  }
  const tap = () => { knownAtTap = new Set(known); give({ type: "ask", to: pick(PEOPLE), name: "n", language: "ur", promptId: r() < 0.7 ? "practice_short" : "practice_together", key: `k${++keyNumber}` } as never); };

  for (let t = 1_000; t < 400_000; t += 1_000) plan(t, sweep);
  const steps = 25;
  for (let i = 0; i < steps; i += 1) {
    plan(r() * 200_000, () => {
      const x = r();
      if (x < 0.4) tap();
      else if (x < 0.55) give({ type: "cancel" });
      else if (x < 0.62) give({ type: "retry", key: `k${++keyNumber}` });
      else if (x < 0.66) { if (state.request) byUser.add(state.request.id); give({ type: "cancelOpen" }); if (state.phase === "none") give({ type: "cancel" }); }
      else if (x < 0.76) { up = !up; if (up) give({ type: "online" }); }
      else if (x < 0.8) busy503 = now + r() * 6_000;
      else if (x < 0.86) { if (!open()) make(2, ME, pick(PEOPLE), r() < 0.7 ? "practice_short" : "practice_together", `other${i}`); }
      else if (x < 0.9) { if (!rows.some((y) => y.from === PEOPLE[0] && y.status === "pending")) make(2, PEOPLE[0]!, ME, "practice_short", `theirs${i}`); }
      else if (x < 0.95) { give({ type: "callSlot", slot: "ringing" }); plan(r() * 15_000, () => { const talk = r() < 0.5; give({ type: "callSlot", slot: talk ? "talking" : "free" }); if (talk) plan(r() * 20_000, () => give({ type: "callSlot", slot: "free" })); }); }
      else if (x < 0.97) give({ type: "foreground" });
      else if (jump) skew += (r() - 0.5) * 600_000;
      else give({ type: "blocked", accountId: pick(PEOPLE) } as never);
    });
  }
  plan(200_500, () => { up = true; busy503 = 0; give({ type: "online" }); });
  queue.sort((a, b) => a.at - b.at || a.n - b.n);
  while (queue.length > 0) {
    let best = 0;
    for (let i = 1; i < queue.length; i += 1) if (queue[i]!.at < queue[best]!.at || (queue[i]!.at === queue[best]!.at && queue[i]!.n < queue[best]!.n)) best = i;
    const item = queue.splice(best, 1)[0]!;
    if (item.at > 399_000) break;
    now = item.at;
    item.run();
  }
  if (!["none", "notSent", "refused", "noCall"].includes(state.phase)) report(`stuck in ${state.phase} 200 s after everything is well again`);
  if (state.leaving !== null) report("leaving never settled");
}
for (let seed = Number(first); seed < Number(first) + Number(runs); seed += 1) simulate(seed);
console.log(`${runs} runs, ${mode}${jump ? ", jumping clock" : ""}`);
for (const [what, { n, seed, note }] of [...found].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(n).padStart(6)}  ${what}  (first seed ${seed}) ${note}`);
