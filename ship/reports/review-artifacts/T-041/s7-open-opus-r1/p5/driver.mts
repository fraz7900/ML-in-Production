// Random sequences against a small model of the server (01622cff) and of the runtime P6 as the slice texts describe it.
// Round 2: adapted to the changed names (readAfter, joinOver, net). Modes: 0 and 1 as in round 1 (1: a join of an ended call is
// refused and nothing else is said); 2: the controller of 7abd6c25 with its two words, a 20 s limit, stubborn refusals, lost words.
// Usage: tsx driver.mts <first seed> <runs> <mode 0|1|2> [log]    MACHINE=<folder> takes a changed copy.
const machine = await import("../../../projects/yaarian/apps/mobile/src/practice/answerMachine");

const { ANSWER_IDLE, card, next } = (machine as any).default ?? machine;
const ME = "acct_me", ASKERS = ["acct_a", "acct_b", "acct_c"];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

type Req = { id: string; requester: string; status: string; callId?: string; by?: "me" | "phone2"; createdAt: number; ends: number };
type Call = { id: string; req: string; state: "accepted" | "ended"; joined: boolean; at: number; stubborn?: boolean; out?: boolean; over?: boolean };

function run(seed: number, mode: number) {
  const refusedWhileFree = mode >= 1, calm = mode === 2 && seed % 3 === 0;
  const rand = rng(seed);
  const chance = (p: number) => rand() < p;
  const between = (a: number, b: number) => a + Math.floor(rand() * (b - a));
  let now = 0, order = 0, netUp = true, state = ANSWER_IDLE(ME), slot = "free";
  const queue: { at: number; n: number; run: () => void }[] = [];
  const at = (delay: number, fn: () => void) => { queue.push({ at: now + delay, n: order++, run: fn }); };
  const reqs = new Map<string, Req>(), calls = new Map<string, Call>();
  const timers = new Map<string, number>();
  const inflight = new Map<string, number>(); // key kind:req
  const log: string[] = [], bad = new Set<string>();
  const problem = (what: string) => { bad.add(what); log.push(`${now} !! ${what}`); };
  const left = new Set<string>(), tapped = new Set<string>(), joinedCalls = new Set<string>(), blocked = new Set<string>();
  const joinTries = new Map<string, number>(), endTimes = new Map<string, number>();
  const yesAt = new Map<string, number>(), takenAt = new Map<string, number>();
  const facts = { joined: 0, said: 0, ends: 0, back: 0, silent: 0, other: 0, over: 0, refused: 0, net: 0, maxJoins: 0, longest: 0, mineEnd: 0, refusedBlocks: 0, backAfterRefusal: 0 };
  const overs = new Map<string, (silent?: boolean) => void>(); const blocking = new Set<string>(), reallyBlocked = new Set<string>(), wasRefused = new Set<string>();
  const quiet = 90_000;

  const view = (r: Req) => ({ id: r.id, requester: r.requester, recipient: ME, status: r.status === "declined" || r.status === "expired" || r.status === "withdrawn" ? "closed" : r.status,
    createdAt: new Date(r.createdAt).toISOString(), expiresAt: new Date(r.ends).toISOString(), ...(r.callId ? { callId: r.callId } : {}) });
  const tellMe = (r: Req) => { const v = view(r); if (netUp && !chance(0.15)) at(between(10, 1500), () => feed({ type: "event", request: v, now })); };
  const close = (r: Req, status: string) => { if (r.status !== "pending") return false; r.status = status; tellMe(r); return true; };
  const callView = (c: Call) => { const r = reqs.get(c.req)!; return { call: { id: c.id, state: c.state }, acceptedByThisSession: c.state === "accepted" ? r.by === "me" : undefined }; };

  function serverAccept(r: Req): any {
    if (r.status === "accepted") { const c = calls.get(r.callId!)!; return r.by === "me" && c.state === "accepted" ? { view: c } : { failure: { kind: "conflict" } }; }
    if (r.status !== "pending") return { failure: { kind: "conflict" } };
    if (now >= r.ends) { close(r, "expired"); return { failure: { kind: "conflict" } }; }
    if (chance(0.05)) return { failure: { kind: "refused", word: ["not_available", "practice_off", "email_not_confirmed"][between(0, 3)] } };
    if (chance(0.05)) return { failure: { kind: "conflict" } }; // B in another call
    if (chance(0.03)) return { failure: { kind: ["rate_limited", "failed", "not_found"][between(0, 3)] } };
    if (chance(0.1)) return { failure: { kind: "server" } }; // nothing stored
    const c: Call = { id: `call_${r.id}`, req: r.id, state: "accepted", joined: false, at: now };
    calls.set(c.id, c); r.status = "accepted"; r.callId = c.id; r.by = "me"; tellMe(r);
    at(30_000, () => { if (!c.joined) c.state = "ended"; });
    // The asker had left: its phone ends the call as soon as it hears of the yes (rule A9).
    if (refusedWhileFree && chance(0.2)) at(between(50, 3000), () => { c.state = "ended"; });
    return chance(0.15) ? { failure: { kind: "server" } } : { view: { ...c } }; // as it was when the server answered
  }
  /** One request: it can be lost on the way there or back, be slow, or come back unreadable. */
  function send(kind: string, id: string, serve: () => any, reply: (answer: any) => void) {
    const key = `${kind}:${id}`;
    if ((inflight.get(key) ?? 0) > 0) problem(`two ${kind} at once`);
    inflight.set(key, (inflight.get(key) ?? 0) + 1);
    let over = false;
    const finish = (answer: any) => { if (over) return; over = true; inflight.set(key, inflight.get(key)! - 1); reply(answer); };
    if (kind === "accept") aborts.set(id, () => at(0, () => finish({ failure: { kind: "no_answer" } })));
    else at(10_000, () => finish({ failure: { kind: "no_answer" } }));
    if (!netUp) return at(between(5, 300), () => finish({ failure: { kind: "no_answer" } }));
    const there = chance(0.08) ? between(1000, 12_000) : between(10, 400);
    if (chance(0.05)) return at(between(100, 12_000), () => finish({ failure: { kind: "no_answer" } }));
    at(there, () => {
      const answer = serve();
      const back = chance(0.08) ? between(1000, 12_000) : between(10, 400);
      at(back, () => finish(!netUp || chance(0.05) ? { failure: { kind: "no_answer" } } : chance(0.05) && !answer.failure ? { failure: { kind: "unreadable" } } : answer));
    });
  }
  const aborts = new Map<string, () => void>();

  function effect(e: any) {
    log.push(`${now}   -> ${JSON.stringify(e)}`);
    const r = reqs.get(e.requestId)!;
    switch (e.type) {
      case "readList": { const startedAt = now; send(`list${order}`, "", () => ({ items: [...reqs.values()].filter((x) => x.status === "pending" || (x.status === "accepted" && calls.get(x.callId!)!.state === "accepted")).map(view) }),
        (a) => { if (a.items) feed({ type: "list", requests: a.items, startedAt, now }); }); return; }
      case "accept":
        if (left.has(r.id)) problem("accept after cancel or block");
        if (!tapped.has(r.id)) problem("accept without a tap");
        send("accept", r.id, () => serverAccept(r), (a) => feed(a.view ? { type: "accepted", requestId: r.id, view: callView(a.view), now } : { type: "failed", of: "accept", requestId: r.id, failure: a.failure, now }));
        return;
      case "decline":
        send("decline", r.id, () => (r.status === "declined" || close(r, now >= r.ends ? "expired" : "declined") && r.status === "declined") ? {} : { failure: { kind: "conflict" } },
          (a) => feed(a.failure ? { type: "failed", of: "decline", requestId: r.id, failure: a.failure, now } : { type: "declined", requestId: r.id, now }));
        return;
      case "readOne":
      case "readAfter": { const name = e.type === "readOne" ? "read" : "readAfter";
        send(e.type, r.id, () => ({ request: view(r) }), (a) => feed(a.failure ? { type: "failed", of: name, requestId: r.id, failure: a.failure, now } : { type: name, request: a.request, now }));
        return; }
      case "readCall":
        send("readCall", r.id, () => ({ view: callView(calls.get(e.callId)!) }), (a) => feed(a.failure ? { type: "failed", of: "readCall", requestId: r.id, failure: a.failure, now } : { type: "callRead", requestId: r.id, view: a.view, now }));
        return;
      case "end": {
        const c = calls.get(e.callId)!;
        facts.ends++;
        if (r.by !== "me") problem("end of a call another phone took");
        if (joinedCalls.has(c.id)) problem("end of a call that was joined");
        if (c.over) problem("end after over");
        c.out = false; // P6 takes back the slot
        endTimes.set(c.id, (endTimes.get(c.id) ?? 0) + 1);
        if (endTimes.get(c.id)! > 3) problem("more than three sends of one end");
        send("end", r.id, () => { c.state = "ended"; return chance(0.3) ? { failure: { kind: "server" } } : {}; },
          (a) => feed(a.failure ? { type: "failed", of: "end", requestId: r.id, failure: a.failure, now } : { type: "ended", requestId: r.id, now }));
        return;
      }
      case "join": {
        if (left.has(r.id)) problem("join after cancel or block");
        if (!tapped.has(r.id)) problem("join without a tap");
        if (slot !== "free") problem("join beside another call");
        const c = calls.get(e.callId)!;
        joinTries.set(c.id, (joinTries.get(c.id) ?? 0) + 1);
        facts.maxJoins = Math.max(facts.maxJoins, joinTries.get(c.id)!);
        if (c.out) problem("a second join while one is out");
        c.stubborn ??= mode === 2 && chance(calm ? 0.4 : 0.15);
        const refuse = slot !== "free" || c.stubborn || (refusedWhileFree && c.state === "ended");
        at(0, () => {
          if (left.has(r.id)) return;
          if (refuse) {
            facts.refused++;
            if (mode === 2 && c.state === "ended") { c.over = true; facts.over++; feed({ type: "joinOver", requestId: r.id, silent: false, now }); }
            feed({ type: "joinRefused", requestId: r.id, now });
            at(chance(0.5) ? 0 : between(50, 500), () => feed({ type: "callSlot", slot, now })); // refresh, then report the slot (text of P5b1)
            return;
          }
          const connect = () => { if (joinedCalls.has(c.id)) problem("joined twice"); c.out = false;
            joinedCalls.add(c.id); c.joined = true; facts.joined++; feed({ type: "joined", requestId: r.id, now }); };
          if (mode < 2) return connect();
          c.out = true;
          const over = (silent = false) => { if (!c.out) return; c.out = false; c.over = true; facts.over++; c.state = "ended"; if (silent) { facts.mineEnd++; left.add(r.id); } feed({ type: "joinOver", requestId: r.id, silent, now }); if (state.yes.answering?.requestId === r.id && silent) problem("a text after my own End"); };
          overs.set(c.id, over);
          const p = rand();
          if (p < 0.1) return; // neither word comes
          const ready = chance(0.2) ? between(3000, 25_000) : between(10, 3000);
          for (let t = 500; t < 20_000; t += 500) at(t, () => { if (c.state === "ended") over(); }); // an event or a read
          at(20_000, () => over()); if (chance(0.1)) at(between(100, 5000), () => over(true));
          at(ready, () => { if (!c.out) return; if (p < 0.3 || c.state === "ended") return over(); connect(); });
        });
        return;
      }
      case "setTimer": {
        const key = `${e.timer}:${e.requestId}`, n = order; timers.set(key, n);
        at(e.delayMs, () => { if (timers.get(key) !== n) return; timers.delete(key);
          if (e.timer === "limit") aborts.get(e.requestId)?.();
          if (e.timer === "net" && state.yes.answering?.requestId === e.requestId && state.yes.answering.joinSent && state.yes.answering.step === "joining") facts.net++;
          feed({ type: "timer", timer: e.timer, requestId: e.requestId, now }); });
      }
    }
  }

  function feed(input: any) {
    const before = state;
    const step = next(state, input);
    state = step.state;
    if (input.type !== "list") log.push(`${now} ${JSON.stringify(input)}`); else log.push(`${now} list(${input.startedAt}) ${input.requests.map((x: any) => x.id + x.status)}`);
    if (step.effects.filter((e: any) => e.type === "end").length > 1) problem("two ends in one step");
    // How did the yes in front stop?
    const was = before.yes.answering, is = state.yes.answering;
    if (was && was.step !== "said" && (!is || is.requestId !== was.requestId || is.step === "said")) {
      const took = now - yesAt.get(was.requestId)!;
      facts.longest = Math.max(facts.longest, took);
      if (took > (was.joinSent ? (mode === 2 ? 45_050 : 20_050) : 20_050)) problem("connecting for too long");
      if (is?.step === "said") facts.said++;
      else if (["cancel", "blocked", "joined"].includes(input.type) || input.silent) { /* asked for */ }
      else if (input.type === "accepted") { facts.other++; if (reqs.get(was.requestId)!.by === "me") problem("my own yes: screen gone without a word"); }
      else if (state.known[was.requestId]) facts.back++;
      else { facts.silent++; problem("late tap: screen gone without a word"); }
    }
    step.effects.forEach(effect);
    // Something must be under way for everything that is not finished.
    const a = state.yes.answering;
    const busy = (id: string, kinds: string[], names: string[]) => kinds.some((k) => (inflight.get(`${k}:${id}`) ?? 0) > 0) || names.some((k) => timers.has(`${k}:${id}`));
    if (a && ["sending", "reading"].includes(a.step) && !busy(a.requestId, [], ["limit"]) && input.type !== "timer") problem("sending without a limit");
    for (const [id, l] of Object.entries(state.yes.leaving) as any) if (!busy(id, [l.step === "await" ? "accept" : l.step === "readRequest" ? "readAfter" : l.step], ["leave", ...(l.step === "await" ? ["limit"] : [])])) problem(`leaving stuck in ${l.step}`);
    if (a?.step === "joining" && !busy(a.requestId, [], [a.joinSent ? "net" : "slot"]) && input.type !== "timer") problem("joining without a clock");
    // The slot has 10 s from the moment the yes was taken, in all.
    if (a?.step === "joining" && !takenAt.has(a.requestId)) takenAt.set(a.requestId, now);
    if (a?.step === "joining" && !a.joinSent && now - takenAt.get(a.requestId)! > 10_050) problem("waits for the slot for more than 10 s");
    const drawn = card(state);
    if (drawn && blocked.has(drawn.request.requester)) problem(reallyBlocked.has(drawn.request.requester) ? "card of somebody REALLY blocked" : "card while the block has no answer");
    if (drawn && left.has(drawn.request.id)) problem("card of a yes walked away from");
    if (drawn && wasRefused.has(drawn.request.requester) && !blocked.has(drawn.request.requester)) facts.backAfterRefusal++;
  }

  // The world
  const starts = between(2, 6);
  for (let i = 0; i < starts; i++) at(between(0, 15_000), () => {
    const requester = ASKERS[between(0, 3)]!;
    if (blocked.has(requester) || [...reqs.values()].some((x) => x.requester === requester && x.status === "pending")) return;
    const r: Req = { id: `r${reqs.size}`, requester, status: "pending", createdAt: now, ends: now + 60_000 };
    reqs.set(r.id, r); tellMe(r);
    at(60_500, () => close(r, "expired"));
    if (chance(0.3)) at(between(100, 40_000), () => close(r, "cancelled"));
    if (chance(0.15)) at(between(100, 30_000), () => { if (r.status !== "pending") return; const c: Call = { id: `call_${r.id}`, req: r.id, state: "accepted", joined: true, at: now }; calls.set(c.id, c); r.status = "accepted"; r.by = "phone2"; r.callId = c.id; tellMe(r); });
    if (chance(0.15)) at(between(100, 40_000), () => { const c = r.callId && calls.get(r.callId); if (c) c.state = "ended"; }); // the asker hangs up
  });
  at(0, () => feed({ type: "start", now }));
  for (let t = 200; t < 60_000; t += between(200, 2500)) at(t, () => {
    const p = rand();
    const c = card(state), a = state.yes.answering;
    if (calm && a && a.step !== "said") return;
    if (p < 0.35 && c) { tapped.add(c.request.id); yesAt.set(c.request.id, now); feed({ type: "yes", requestId: c.request.id, now }); if (chance(0.3)) feed({ type: "yes", requestId: c.request.id, now }); }
    else if (p < 0.4 && c) feed({ type: "notNow", requestId: c.request.id, now });
    else if (p < 0.5 && a && a.step !== "said") { left.add(a.requestId); feed({ type: "cancel", requestId: a.requestId, now }); }
    else if (p < 0.65 && a?.step === "said") feed({ type: "close", requestId: a.requestId, now });
    else if (p < 0.72) { netUp = !netUp; if (netUp) feed({ type: "online", now }); }
    else if (p < 0.8) { slot = ["free", "ringing", "talking"][between(0, 3)]!; feed({ type: "callSlot", slot, now }); }
    else if (p < 0.83) feed({ type: "foreground", now });
    else if (p < 0.88) { const who = ASKERS[between(0, 3)]!; if (blocked.has(who)) return;
      blocked.add(who); const refuse = chance(0.6); const elsewhere = !refuse && chance(0.4);
      const run1 = a && a.step !== "said" && reqs.get(a.requestId)!.requester === who ? a : null;
      const call = run1?.callId ? calls.get(run1.callId)! : null; const held = call?.out === true;
      const machineFirst = chance(0.5);
      if (run1) left.add(run1.requestId);
      const controller = () => { if (held && call!.out) { overs.get(call!.id)!(true); } };
      const serverBlocks = () => { reallyBlocked.add(who); for (const r of reqs.values()) if (r.requester === who) { close(r, "withdrawn"); if (r.callId) calls.get(r.callId)!.state = "ended"; } };
      if (elsewhere) serverBlocks();
      if (machineFirst) { feed({ type: "blocked", accountId: who, now }); controller(); } else { controller(); feed({ type: "blocked", accountId: who, now }); }
      if (state.yes.answering && state.yes.answering.from === who && state.yes.answering.step !== "said") problem("still answering somebody blocked");
      if (state.yes.answering?.from === who && !(a?.step === "said")) problem("a text after a block");
      if (elsewhere) return;
      if (refuse) at(between(20, 9000), () => { blocked.delete(who); wasRefused.add(who); facts.refusedBlocks++; if (held) call!.state = "ended"; feed({ type: "blockFailed", accountId: who, now }); });
      else at(between(20, 9000), serverBlocks);
    }
  });
  while (queue.length > 0) {
    queue.sort((x, y) => x.at - y.at || x.n - y.n);
    const item = queue.shift()!;
    if (item.at > 60_000 + quiet) break;
    now = item.at; item.run();
    if (order > 20_000) { problem("no end"); break; }
  }
  const a = state.yes.answering;
  if (a && a.step !== "said") problem(`stuck at the end in ${a.step}`);
  if (Object.keys(state.yes.leaving).length > 0) problem("leaving never finished");
  return { bad, log, facts };
}

const [first = "1", runs = "2000", mode = "0", show] = process.argv.slice(2);
const seen = new Map<string, { n: number; seed: number; length: number }>();
const total: Record<string, number> = {};
for (let seed = Number(first); seed < Number(first) + Number(runs); seed++) {
  const { bad, log, facts } = run(seed, Number(mode));
  for (const [k, v] of Object.entries(facts)) total[k] = ["maxJoins", "longest"].includes(k) ? Math.max(total[k] ?? 0, v) : (total[k] ?? 0) + v;
  for (const b of bad) { const e = seen.get(b); if (!e || log.length < e.length) seen.set(b, { n: (e?.n ?? 0) + 1, seed, length: log.length }); else e.n++; }
  if (show) console.log(log.join("\n"));
}
console.log(JSON.stringify({ first, runs, mode, total }), "\n", [...seen].map(([k, v]) => `${v.n} x ${k} (shortest seed ${v.seed})`).join("\n "));
