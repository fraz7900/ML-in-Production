// Round 2: round 1's simulation (sim.ts) carried over to the inputs of P3d, with a call controller that behaves as plan 10
// "Joining" says (End goes out before `joinOver` and takes its own time), and a count of what happens to the other phone's requests.
// Usage: tsx sim2.ts <first seed> <runs> sensible|literal [jump] [trace] [late]
//   sensible: every join gets one word. literal: the word may be missing (the 25 s net), and joinPractice may say false.
//   late: `joinOver` comes only after the controller's End has its answer.
import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState } from "../../../projects/yaarian/apps/mobile/src/practice/askMachine";

const [first, runs, mode, ...flags] = process.argv.slice(2);
const literal = mode === "literal";
const jump = flags.includes("jump");
const trace = flags.includes("trace");
const late = flags.includes("late");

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
const reached = new Map<string, number>();
const reach = (what: string) => reached.set(what, (reached.get(what) ?? 0) + 1);

function simulate(seed: number): void {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const said = new Set<string>();
  const report = (what: string, note = "") => {
    if (trace) console.log(`!! ${what} ${note}`);
    if (said.has(what)) return;
    said.add(what);
    const old = found.get(what);
    found.set(what, { n: (old?.n ?? 0) + 1, seed: old?.seed ?? seed, note: old?.note ?? note });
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
  const known = new Set<string>();
  let knownAtPost = new Set<string>();
  let knownAtAct = new Set<string>(); // at the asker's last tap of any kind on this phone
  let answers = new Set<string>(); // what the POSTs of this key got
  const joins = new Map<string, number>();
  const ends = new Map<string, number>();
  const posts: number[] = [];
  let lastKey = "";
  let keyNumber = 0;
  const byUser = new Set<string>();
  let endInFlight = 0;
  let controllerEnds = 0;
  const holding = new Map<string, boolean>();
  let last = { person: PEOPLE[0]!, promptId: "practice_short" };
  let slotNow = "free";

  const view = (row: Row) => ({
    id: row.id, kind: "practice", requester: row.from, recipient: row.to, language: "ur", promptId: row.promptId, status: row.status,
    createdAt: new Date(1e12 + row.created).toISOString(), expiresAt: new Date(1e12 + row.created + 60_000).toISOString(),
    ...(row.status === "accepted" ? { callId: row.callId } : {}),
  });
  const tell = (row: Row) => {
    const seen = view(row);
    plan(20 + r() * 300, () => { if (up && r() > 0.3) { give({ type: "event", request: seen } as never); known.add(row.id); } });
  };
  const sweep = () => {
    for (const row of rows) {
      if (row.status === "pending" && now - row.created >= 60_000) { row.status = "closed"; tell(row); }
      if (row.callLive && !row.joined && now - row.accepted > 30_000) {
        row.callLive = false;
        if (row.phone === 1 && row.from === ME) reach(`yes in vain (${ends.has(row.id) ? "End sent" : joins.has(row.id) ? "join sent" : `phase ${state.phase}`})`);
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
        if (phone === 2) { row.joined = true; plan(40_000, () => { row.callLive = false; }); }
      } else row.status = "closed";
      tell(row);
    });
    return row;
  };
  const http = (serve: () => { ok?: unknown; kind?: string }, done: (answer: { ok?: unknown; kind?: string }) => void) => {
    const there = 20 + r() * 200;
    const slow = r() < 0.04;
    if (!up) { plan(r() < 0.5 ? 50 : 10_000, () => done({ kind: "no_answer" })); return; }
    plan(there, () => {
      const answer = now < busy503 ? { kind: "server" } : serve();
      if (!up || slow) { plan(10_000 - there, () => done({ kind: "no_answer" })); return; }
      plan(20 + r() * 200, () => done(up ? answer : { kind: "no_answer" }));
    });
  };
  const learn = (request: { id: string }) => known.add(request.id);
  const other = (row: Row, what: string) => {
    if (row.phone !== 2 || byUser.has(row.id)) return;
    const when = knownAtPost.has(row.id) ? "KNOWN before the tap's first POST"
      : knownAtAct.has(row.id) ? "known before the asker's last tap (Try again, Close, Cancel)" : "never known before";
    report(`other phone's request ${what}: ${when}; POSTs: ${[...answers].sort().join("+") || "still under way"}`);
  };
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
          knownAtPost = new Set(known);
          answers = new Set();
        }
        if (endInFlight > 0) report("post goes out while an End of the machine has no answer yet");
        if (controllerEnds > 0) report("post goes out while the controller's End (joinOver) has no answer yet");
        http(() => {
          const same = rows.find((x) => x.key === key);
          if (same) return { ok: view(same) };
          if (rows.some((x) => x.callLive && x.from === ME)) return { kind: "conflict" };
          if (open() || rows.some((x) => x.from === to && x.status === "pending")) return { kind: "conflict" };
          if (r() < 0.05) return { kind: "rate_limited" };
          const row = make(1, ME, to, promptId, key);
          const hidden = r();
          return hidden < 0.03 ? { kind: "unreadable" } : hidden < 0.06 ? (reach("503 after the COMMIT"), { kind: "server" }) : { ok: view(row) };
        }, (a) => {
          answers.add(a.kind ?? "ok");
          if (a.ok) { give({ type: "reply", of: "create", request: a.ok } as never); learn(a.ok as never); }
          else give({ type: "failed", of: "create", failure: { kind: a.kind } } as never);
        });
        break;
      }
      case "readList":
        http(() => ({ ok: rows.filter((x) => x.status === "pending" || x.callLive).map(view) }), (a) => {
          if (a.ok) { give({ type: "list", asked: effect.asked, requests: a.ok } as never); (a.ok as { id: string }[]).forEach(learn); }
          else give({ type: "failed", of: "list", asked: effect.asked, failure: { kind: a.kind } } as never);
        });
        break;
      case "readOne": {
        const id = effect.requestId;
        if (typeof id !== "string") { report("readOne without an id"); break; }
        http(() => ({ ok: view(rows.find((x) => x.id === id)!) }), (a) => give((a.ok ? { type: "reply", of: "read", asked: effect.asked, request: a.ok }
          : { type: "failed", of: "read", asked: effect.asked, requestId: id, failure: { kind: a.kind } }) as never));
        break;
      }
      case "cancelRequest": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        other(row, "cancelled");
        http(() => {
          if (row.status === "pending") { row.status = "cancelled"; tell(row); }
          return row.status === "cancelled" ? { ok: view(row) } : { kind: "conflict" };
        }, (a) => give((a.ok ? { type: "reply", of: "cancel", request: a.ok } : { type: "failed", of: "cancel", requestId: row.id, failure: { kind: a.kind } }) as never));
        break;
      }
      case "endCall": {
        const row = rows.find((x) => x.callId === effect.callId)!;
        reach("End");
        ends.set(row.id, (ends.get(row.id) ?? 0) + 1);
        if (ends.get(row.id)! > 1) report("two Ends for one call by the machine");
        if (joins.has(row.id)) reach("End after a join was sent");
        other(row, "ENDED");
        const held = holding.get(effect.callId);
        if (held !== undefined) { reach("End takes the join back"); holding.delete(effect.callId); give({ type: "joinOver", callId: effect.callId, silent: true }); }
        endInFlight += 1;
        http(() => { row.callLive = false; return { ok: 1 }; }, () => { endInFlight -= 1; give({ type: "ended", callId: effect.callId }); });
        break;
      }
      case "join": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        reach("join");
        joins.set(row.id, (joins.get(row.id) ?? 0) + 1);
        if (joins.get(row.id)! > 1) report("two joins for one request");
        if (ends.has(row.id)) report("join after this run had ended the call");
        other(row, "JOINED");
        if (slotNow !== "free") { reach("joinPractice false"); break; }
        const fate = r();
        if (literal && fate < 0.15) { reach("no word"); break; }
        holding.set(effect.callId, true);
        const over = () => {
          controllerEnds += 1;
          const word = () => { reach("joinOver"); give({ type: "joinOver", callId: effect.callId, silent: fate > 0.95 }); };
          http(() => { row.callLive = false; return { ok: 1 }; }, () => { controllerEnds -= 1; if (late) word(); });
          if (!late) word();
        };
        plan(100 + r() * (r() < 0.2 ? 19_900 : 3_000), () => {
          if (!holding.delete(effect.callId)) return; // taken back
          if (up && row.callLive && fate < 0.8) { row.joined = true; reach("joined"); give({ type: "joined", callId: effect.callId }); plan(3_000, () => { row.callLive = false; }); }
          else over();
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
    if (trace) console.log((now / 1000).toFixed(2), JSON.stringify(input).slice(0, 170), "->", state.phase, state.leaving ? `leaving:${state.leaving.id}` : "", JSON.stringify(step.effects).slice(0, 260));
    const mineOpen = rows.some((x) => x.key === lastKey && (x.status === "pending" || x.callLive));
    if (state.phase === "notSent" && before.phase !== "notSent") { reach("notSent"); if (mineOpen) report(`'not sent' although the request is open or accepted (POSTs: ${[...answers].sort().join("+")})`); }
    if (state.phase === "refused" && before.phase !== "refused" && mineOpen) report(`refused(${state.refusal}) although this tap's request is open or accepted`);
    if (state.phase === "refused" && state.refusal === "conflict" && before.phase === "unsure" && !rows.some((x) => x.callLive && x.phone === 2)) report(`'You may be in a call on another device' and there is no other device (controller End open: ${controllerEnds > 0})`);
    if (state.phase === "waiting" && before.phase !== "waiting" && input.type !== "reply" && input.type !== "list") report("waiting without 201, 200 or list");
    if (before.phase === "none" && ["waiting", "joining", "noCall", "notSent"].includes(state.phase)) report(`from none to ${state.phase}`);
    step.effects.forEach(act);
  }
  const slot = (value: string) => { slotNow = value; give({ type: "callSlot", slot: value } as never); };
  const seen = () => { knownAtAct = new Set(known); };
  const tap = () => { seen(); last = { person: pick(PEOPLE), promptId: r() < 0.7 ? "practice_short" : "practice_together" }; give({ type: "ask", to: last.person, name: "n", language: "ur", promptId: last.promptId, key: `k${++keyNumber}` } as never); };

  for (let t = 1_000; t < 400_000; t += 1_000) plan(t, sweep);
  for (let i = 0; i < 25; i += 1) {
    plan(r() * 200_000, () => {
      const x = r();
      if (x < 0.4) tap();
      else if (x < 0.55) { seen(); give({ type: "cancel" }); }
      else if (x < 0.62) { seen(); give({ type: "retry", key: `k${++keyNumber}` }); }
      else if (x < 0.66) { seen(); if (state.phase === "refused" && state.request) byUser.add(state.request.id); give({ type: "cancelOpen" }); if (state.phase === "none") give({ type: "cancel" }); }
      else if (x < 0.75) { up = !up; if (up) give({ type: "online" }); }
      else if (x < 0.8) busy503 = now + r() * 6_000;
      else if (x < 0.87) { if (!open() && !rows.some((y) => y.callLive && y.from === ME)) make(2, ME, last.person, last.promptId, `other${i}`); }
      else if (x < 0.9) { if (!rows.some((y) => y.from === PEOPLE[0] && y.status === "pending")) make(2, PEOPLE[0]!, ME, "practice_short", `theirs${i}`); }
      else if (x < 0.95) { slot("ringing"); plan(r() * 15_000, () => { const talk = r() < 0.5; slot(talk ? "talking" : "free"); if (talk) plan(r() * 20_000, () => slot("free")); }); }
      else if (x < 0.97) give({ type: "foreground" });
      else if (jump) skew += (r() - 0.5) * 600_000;
      else give({ type: "blocked", accountId: pick(PEOPLE) } as never);
    });
  }
  plan(200_500, () => { up = true; busy503 = 0; give({ type: "online" }); });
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
console.log(`seeds ${first} to ${Number(first) + Number(runs) - 1}, ${mode} ${flags.join(" ")}`);
for (const [what, { n, seed, note }] of [...found].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(n).padStart(6)} runs  ${what}  (first seed ${seed}) ${note}`);
console.log("reached:", [...reached].sort().map(([what, n]) => `${what} ${n}`).join("; "));
