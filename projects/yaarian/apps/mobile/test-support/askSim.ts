// The reviewer's simulation of T-041 S7 P3, shortened: the real machine, a runtime that does what the P4 list says, a
// model of the server, a network that loses requests and answers, a second phone, a friend's ring and a jumping clock.
import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState } from "../src/practice/askMachine";

type Input = AskInput extends infer I ? (I extends AskInput ? Omit<I, "now"> : never) : never;
type Answer = { ok?: unknown; kind?: string };
interface Row { id: string; key: string; mine: boolean; to: string; from: string; promptId: string; status: string; created: number; callId: string; live: boolean }

const ME = `acct_${"A".repeat(22)}`;
const PEOPLE = [`acct_${"B".repeat(22)}`, `acct_${"C".repeat(22)}`] as const;

/** One run of 200 s of taps and troubles, then 200 s in which all is well. */
export function simulate(seed: number, broken: Map<string, number>, happened: Map<string, number>): void {
  let s = seed;
  const r = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const note = (to: Map<string, number>, what: string) => { if (!to.has(what)) to.set(what, seed); };
  let now = 0;
  let skew = 0;
  let up = true;
  let busy503 = 0;
  let endsOpen = 0;
  let keys = 0;
  let lastKey = "";
  let chosen: { person: string; promptId: string } = { person: PEOPLE[0], promptId: "practice_short" }; // the second phone likes the same
  let state: AskState = ASK_IDLE(ME as never);
  const queue: { at: number; run: () => void }[] = [];
  const plan = (delay: number, run: () => void) => { queue.push({ at: now + Math.round(delay), run }); };
  const rows: Row[] = [];
  const timers = new Map<string, number>();
  const told = new Set<string>(); // every id this phone was told of
  let toldBefore = new Set<string>(); // those told when the latest key's first POST went out
  const posts: number[] = [];
  const once = new Set<string>();
  const only = (what: string) => { if (once.has(what)) note(broken, `twice: ${what.split(" ")[0]}`); once.add(what); note(happened, what.split(" ")[0]!); };

  const view = ({ id, from, to, promptId, status, created, callId }: Row) => ({
    id, kind: "practice", requester: from, recipient: to, language: "ur", promptId, status, ...(status === "accepted" ? { callId } : {}),
    createdAt: new Date(1e12 + created).toISOString(), expiresAt: new Date(1e12 + created + 60_000).toISOString(),
  });
  const push = (row: Row) => { const seen = view(row); plan(20 + r() * 300, () => { if (up && r() > 0.3) give({ type: "event", request: seen } as never); }); };
  const make = (mine: boolean, from: string, to: string, promptId: string, key: string): Row => {
    const id = `treq_${String(rows.length).padStart(22, "0")}`;
    const row: Row = { id, key, mine, from, to, promptId, status: "pending", created: now, callId: `call_${id.slice(5)}`, live: false };
    rows.push(row);
    const fate = r();
    if (fate < 0.65) plan(500 + r() * 50_000, () => {
      if (row.status !== "pending") return;
      row.live = fate < 0.45 && !rows.some((x) => x.live);
      row.status = row.live ? "accepted" : "closed";
      if (row.live) plan(30_000, () => { row.live = false; });
      push(row);
    });
    plan(60_000, () => { if (row.status === "pending") { row.status = "closed"; push(row); } });
    return row;
  };
  // One HTTP request: it may never arrive, and its answer may be lost or take over 10 s.
  const http = (serve: () => Answer, done: (answer: Answer) => void) => {
    if (!up) { plan(r() < 0.5 ? 50 : 10_000, () => done({ kind: "no_answer" })); return; }
    const there = 20 + r() * 200;
    const slow = r() < 0.04;
    plan(there, () => {
      const answer = now < busy503 ? { kind: "server" } : serve();
      plan(slow ? 10_000 - there : 20 + r() * 200, () => done(up && !slow ? answer : { kind: "no_answer" }));
    });
  };
  const answer = (of: "create" | "read" | "cancel", a: Answer, requestId?: string, asked?: number) => {
    const number = asked === undefined ? {} : { asked };
    give((a.ok ? { type: "reply", of, ...number, request: a.ok } : { type: "failed", of, ...number, requestId, failure: { kind: a.kind } }) as never);
  };
  const other = (row: Row, what: string) => { if (!row.mine && toldBefore.has(row.id)) note(broken, `${what} of the other phone's request`); };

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
        if (key !== lastKey) { lastKey = key; toldBefore = new Set(told); }
        posts.push(now);
        if (posts.filter((at) => now - at < 60_000).length > 6) note(broken, "more than 6 creates a minute");
        if (endsOpen > 0) note(broken, "a POST while an End has no answer");
        http(() => {
          const same = rows.find((x) => x.key === key);
          if (same) return { ok: view(same) };
          if (rows.some((x) => (x.live && x.from === ME) || (x.status === "pending" && (x.from === ME || x.from === to)))) return { kind: "conflict" };
          return r() < 0.05 ? { kind: "rate_limited" } : { ok: view(make(true, ME, to, promptId, key)) };
        }, (a) => { answer("create", a); if (a.ok) told.add((a.ok as Row).id); });
        break;
      }
      case "readList":
        http(() => ({ ok: rows.filter((x) => x.status === "pending" || x.live).map(view) }), (a) => {
          const { asked } = effect;
          give((a.ok ? { type: "list", asked, requests: a.ok } : { type: "failed", of: "list", asked, failure: { kind: a.kind } }) as never);
          if (a.ok) (a.ok as Row[]).forEach((x) => told.add(x.id));
        });
        break;
      case "readOne":
        http(() => ({ ok: view(rows.find((x) => x.id === effect.requestId)!) }), (a) => answer("read", a, effect.requestId, effect.asked));
        break;
      case "cancelRequest": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        other(row, "a cancel");
        http(() => {
          if (row.status === "pending") { row.status = "cancelled"; push(row); }
          return row.status === "cancelled" ? { ok: view(row) } : { kind: "conflict" };
        }, (a) => answer("cancel", a, row.id));
        break;
      }
      case "endCall": {
        const row = rows.find((x) => x.callId === effect.callId)!;
        only(`End ${row.id}`);
        other(row, "an End");
        endsOpen += 1;
        http(() => { row.live = false; return { ok: 1 }; }, () => { endsOpen -= 1; give({ type: "ended", callId: row.callId }); });
        break;
      }
      case "join": {
        const row = rows.find((x) => x.id === effect.requestId)!;
        only(`join ${row.id}`);
        other(row, "a join");
        const fate = r();
        if (fate < 0.1) break; // neither word comes
        plan(20 + r() * 5_000, () => {
          if (fate < 0.8 && row.live && up) { give({ type: "joined", callId: row.callId }); return; }
          row.live = false; // the call controller sends its own End
          give({ type: "joinOver", callId: row.callId, silent: fate > 0.95 });
        });
        break;
      }
    }
  };
  function give(input: Input): void {
    const before = state.phase;
    const step = next(state, { ...input, now: 1e12 + now + skew } as AskInput);
    state = step.state;
    if (state.phase === "notSent" && before !== "notSent") {
      note(happened, "notSent");
      if (rows.some((x) => x.key === lastKey && (x.status === "pending" || x.live))) note(broken, "'not sent' for a stored request");
    }
    step.effects.forEach(act);
  }

  for (let i = 0; i < 25; i += 1) {
    plan(r() * 200_000, () => {
      const x = r();
      const person = PEOPLE[r() < 0.5 ? 0 : 1];
      const promptId = r() < 0.7 ? "practice_short" : "practice_together";
      if (x < 0.4) { chosen = { person, promptId }; give({ type: "ask", to: person, name: "n", language: "ur", promptId, key: `k${++keys}` } as never); }
      else if (x < 0.55) give({ type: "cancel" });
      else if (x < 0.62) give({ type: "retry", key: `k${++keys}` });
      else if (x < 0.72) { up = !up; if (up) give({ type: "online" }); }
      else if (x < 0.77) busy503 = now + r() * 6_000;
      else if (x < 0.84) { if (!rows.some((y) => y.from === ME && y.status === "pending")) make(false, ME, chosen.person, chosen.promptId, `other${i}`); }
      else if (x < 0.87) { if (!rows.some((y) => y.from === PEOPLE[0] && y.status === "pending")) make(false, PEOPLE[0], ME, promptId, `theirs${i}`); }
      else if (x < 0.93) {
        give({ type: "callSlot", slot: "ringing" });
        plan(r() * 15_000, () => { give({ type: "callSlot", slot: r() < 0.5 ? "talking" : "free" }); plan(r() * 20_000, () => give({ type: "callSlot", slot: "free" })); });
      } else if (x < 0.95) give({ type: "foreground" });
      else if (x < 0.98) skew += (r() - 0.5) * 600_000;
      else give({ type: "blocked", accountId: person } as never);
    });
  }
  plan(200_500, () => { up = true; busy503 = 0; give({ type: "online" }); });
  while (queue.length > 0) {
    let first = 0;
    for (let i = 1; i < queue.length; i += 1) if (queue[i]!.at < queue[first]!.at) first = i;
    const item = queue.splice(first, 1)[0]!;
    if (item.at > 400_000) break;
    now = item.at;
    item.run();
  }
  if (!["none", "notSent", "refused", "noCall"].includes(state.phase)) note(broken, `no end: ${state.phase}`);
  if (state.leaving !== null) note(broken, "no end: still leaving");
}
