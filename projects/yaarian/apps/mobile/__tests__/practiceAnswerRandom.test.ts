// T-041 S7 P5d: the machine against a small model of the server and of the runtime, in fixed random runs.
import type { TalkRequest } from "@yaarian/shared";

import type { PracticeCallView } from "../src/calls/callApi";
import { ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type CallSlotState } from "../src/practice/answerMachine";
import type { PracticeFailure } from "../src/practice/practiceApi";

const RUNS = 800;
const ME = "acct_me";
const ASKERS = ["acct_a", "acct_b", "acct_c"] as const;
const SLOTS: readonly CallSlotState[] = ["free", "ringing", "talking"];

interface Request {
  id: string;
  requester: string;
  status: "pending" | "accepted" | "cancelled" | "closed";
  call?: Call;
  ends: number;
}
interface Call {
  id: string;
  request: Request;
  over: boolean;
  /** The yes of this phone made it. */
  mine: boolean;
  connected: boolean;
  /** `joinPractice` returns false every time. */
  stubborn: boolean;
  /** The controller said `joinOver`: it has sent the "End" itself. */
  saidOver: boolean;
}
type Answer<T> = { ok: T } | { failure: PracticeFailure };
type NoTime<T> = T extends unknown ? Omit<T, "now"> : never;

function random(seed: number) {
  let s = seed >>> 0;
  const value = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const chance = (p: number) => value() < p;
  const between = (a: number, b: number) => a + Math.floor(value() * (b - a));
  return { value, chance, between };
}

function simulate(seed: number) {
  const { value, chance, between } = random(seed);
  /** In a calm run nobody disturbs a yes: only so does an endless wait show. */
  const calm = seed % 4 === 0;
  let now = 0;
  let order = 0;
  let state = ANSWER_IDLE(ME);
  let slot: CallSlotState = "free";
  let online = true;
  const queue: { at: number; order: number; run: () => void }[] = [];
  const later = (delay: number, run: () => void) => queue.push({ at: now + delay, order: order++, run });
  const requests = new Map<string, Request>();
  const timers = new Map<string, number>();
  const problems = new Set<string>();
  const tapped = new Map<string, number>();
  const left = new Set<string>();
  const joinOut = new Set<Call>();
  const blocked = new Set<string>();
  const joins = new Map<Call, number>();
  const facts = { joined: 0, said: 0, ended: 0, over: 0, refused: 0, silent: 0, unblocked: 0, reads: 0 };
  const problem = (what: string) => problems.add(`seed ${seed} at ${now}: ${what}`);

  const view = ({ id, requester, status, call, ends }: Request) => ({
    id, requester, recipient: ME, status, kind: "practice", language: "ur", promptId: "practice_short",
    createdAt: new Date(ends - 60_000).toISOString(), expiresAt: new Date(ends).toISOString(),
    ...(call === undefined ? {} : { callId: call.id }),
  }) as unknown as TalkRequest;
  /** No marker once the call is over. */
  const callView = (call: Call) => ({
    call: { id: call.id, state: call.over ? "ended" : "accepted" },
    ...(call.over ? {} : { acceptedByThisSession: call.mine }),
  }) as unknown as PracticeCallView;
  const tell = (request: Request) => {
    const word = view(request);
    if (!chance(0.15)) later(between(10, 1500), () => feed({ type: "event", request: word }));
  };
  const close = (request: Request, status: "cancelled" | "closed") => {
    if (request.status !== "pending") return false;
    request.status = status;
    tell(request);
    return true;
  };
  const start = (request: Request, mine: boolean): Call => {
    const stubborn = chance(calm ? 0.6 : 0.15);
    const call: Call = { id: `call_${request.id}`, request, over: false, mine, connected: false, stubborn, saidOver: false };
    request.status = "accepted";
    request.call = call;
    tell(request);
    later(30_000, () => { if (!call.connected) call.over = true; });
    return call;
  };

  /** One request: lost on the way there or back, slow, or unreadable. The runtime breaks each off after 10 s. */
  function send<T>(serve: () => Answer<T>, reply: (answer: Answer<T>) => void) {
    let done = false;
    const finish = (answer: Answer<T>) => { if (!done) { done = true; reply(answer); } };
    const way = () => between(10, chance(0.1) ? 12_000 : 400);
    later(10_000, () => finish({ failure: { kind: "no_answer" } }));
    if (!online) return later(between(5, 300), () => finish({ failure: { kind: "no_answer" } }));
    if (chance(0.1)) return;
    later(way(), () => {
      const answer = serve();
      const garbled: Answer<T> = "ok" in answer && chance(0.05) ? { failure: { kind: "unreadable" } } : answer;
      later(way(), () => finish(chance(0.05) ? { failure: { kind: "no_answer" } } : garbled));
    });
  }

  function accept(request: Request): Answer<PracticeCallView> {
    const made = request.call;
    if (made !== undefined) return made.mine && !made.over ? { ok: callView(made) } : { failure: { kind: "conflict" } };
    if (request.status !== "pending" || now >= request.ends) return { failure: { kind: "conflict" } };
    if (chance(0.1)) {
      const word = (["not_available", "practice_off", "email_not_confirmed"] as const)[between(0, 3)]!;
      return { failure: chance(0.5) ? { kind: "refused", word } : { kind: chance(0.5) ? "conflict" : "rate_limited" } };
    }
    if (chance(0.1)) return { failure: { kind: "server" } };
    const call = start(request, true);
    // The asker had left: their phone ends the call as soon as it hears of the yes.
    if (chance(0.15)) later(between(1, 3000), () => { call.over = true; });
    return chance(0.15) ? { failure: { kind: "server" } } : { ok: callView(call) };
  }

  /** `joinPractice` as P2b describes it: false at once, or true and later at most one of the two words. */
  function join(request: Request) {
    const call = request.call!;
    const requestId = request.id;
    if (slot !== "free") problem("a join beside another call");
    if (call.connected || joinOut.has(call)) problem("two joins of one call");
    // Refusals are a pause apart, so the 10 s hold only so many.
    joins.set(call, (joins.get(call) ?? 0) + 1);
    if (joins.get(call)! > 20) return problem("join after join without the clock");
    later(0, () => {
      if (left.has(requestId)) return;
      if (call.over || call.stubborn || chance(0.2)) {
        facts.refused++;
        if (call.over) { call.saidOver = true; feed({ type: "joinOver", requestId, silent: false }); }
        feed({ type: "joinRefused", requestId });
        later(chance(0.5) ? 0 : between(50, 500), () => feed({ type: "callSlot", slot }));
        return;
      }
      joinOut.add(call);
      const outcome = value();
      // Now and then neither word comes: the net is for that.
      if (outcome < 0.15) return;
      later(between(10, 3000), () => {
        if (left.has(requestId) || call.saidOver) return;
        if (outcome < 0.75 || call.over) {
          // Or it is my own "End call".
          const silent = !call.over && outcome < 0.45;
          facts[silent ? "silent" : "over"]++;
          call.saidOver = true;
          call.over = true;
          feed({ type: "joinOver", requestId, silent });
          if (silent && state.yes.answering?.requestId === requestId) problem("a text after my own End");
          return;
        }
        call.connected = true;
        facts.joined++;
        feed({ type: "joined", requestId });
      });
    });
  }

  function perform(effect: AnswerEffect) {
    if (effect.type === "readList") {
      const startedAt = now;
      send(() => ({ ok: [...requests.values()].filter((r) => r.status === "pending").map(view) }), (a) => {
        if ("ok" in a) feed({ type: "list", requests: a.ok, startedAt });
      });
      return;
    }
    const request = requests.get(effect.requestId)!;
    const requestId = request.id;
    const failed = (of: "accept" | "decline" | "read" | "readAfter" | "readCall" | "end", failure: PracticeFailure) =>
      feed({ type: "failed", of, requestId, failure });
    switch (effect.type) {
      case "accept":
        if (!tapped.has(requestId) || left.has(requestId)) problem("a yes without a tap, or after it was taken back");
        return send(() => accept(request), (a) => ("ok" in a ? feed({ type: "accepted", requestId, view: a.ok }) : failed("accept", a.failure)));
      case "decline":
        return send<null>(() => (close(request, "closed") ? { ok: null } : { failure: { kind: "conflict" } }),
          (a) => ("ok" in a ? feed({ type: "declined", requestId }) : failed("decline", a.failure)));
      case "readCard":
        if (state.shownId !== requestId || slot !== "free" || state.yes.answering !== null) problem("a read of a card out of sight");
        facts.reads++;
        return send(() => ({ ok: view(request) }), (a) =>
          feed("ok" in a ? { type: "cardRead", request: a.ok } : { type: "cardFailed", requestId, failure: a.failure }));
      case "readOne":
      case "readAfter": {
        const [type, of] = effect.type === "readOne" ? (["read", "read"] as const) : (["readAfter", "readAfter"] as const);
        return send(() => ({ ok: view(request) }), (a) => ("ok" in a ? feed({ type, request: a.ok }) : failed(of, a.failure)));
      }
      case "readCall":
        return send(() => ({ ok: callView(request.call!) }),
          (a) => ("ok" in a ? feed({ type: "callRead", requestId, view: a.ok }) : failed("readCall", a.failure)));
      case "end": {
        const call = request.call!;
        facts.ended++;
        if (!call.mine) problem("an end of a call another phone took");
        if (call.connected) problem("an end of a call that was joined");
        if (call.saidOver) problem("an end after the controller said over");
        return send<null>(() => { call.over = true; return chance(0.3) ? { failure: { kind: "server" } } : { ok: null }; },
          (a) => ("ok" in a ? feed({ type: "ended", requestId }) : failed("end", a.failure)));
      }
      case "join":
        return join(request);
      case "setTimer": {
        const key = `${effect.timer}:${requestId}`;
        const mine = order;
        timers.set(key, mine);
        later(effect.delayMs, () => {
          if (timers.get(key) === mine) feed({ type: "timer", timer: effect.timer, requestId } as NoTime<AnswerInput>);
        });
      }
    }
  }

  /** A call this phone took and will not join must be ended. */
  function missingEnd(before: typeof state, input: NoTime<AnswerInput>, effects: readonly AnswerEffect[]) {
    const ends = (id: string) => effects.some((effect) => effect.type === "end" && effect.requestId === id);
    if (input.type === "accepted" && input.view.acceptedByThisSession === true) {
      const cleaning = before.yes.leaving[input.requestId];
      if (cleaning !== undefined && cleaning.step !== "end" && !ends(input.requestId)) problem("a late yes reply without End");
    }
    const was = before.yes.answering;
    if (was?.step !== "joining" || state.yes.answering?.step === "joining") return;
    const theirs = input.type === "joined" || input.type === "joinOver" || (input.type === "blocked" && was.joinSent);
    if (!theirs && !ends(was.requestId)) problem(`gave up the join on ${input.type} without End`);
  }

  function feed(input: NoTime<AnswerInput>) {
    const before = state;
    const step = next(state, { ...input, now } as AnswerInput);
    state = step.state;
    missingEnd(before, input, step.effects);
    if (state.yes.answering?.step === "said" && input.type !== "close") facts.said++;
    step.effects.forEach(perform);
    const drawn = card(state);
    if (drawn !== null && blocked.has(drawn.request.requester)) problem("a card of a blocked person");
    const running = state.yes.answering;
    if (running === null || running.step === "said") return;
    // The asker waits: 10 s for the yes and 10 s for the slot, or 25 s more once a join is out.
    const waited = now - tapped.get(running.requestId)!;
    if (waited > (running.joinSent ? 45_100 : 20_100)) problem(`still ${running.step} after ${waited} ms`);
  }

  const askers = between(2, 6);
  for (let i = 0; i < askers; i++) later(between(0, 15_000), () => {
    const requester = ASKERS[between(0, 3)]!;
    if (blocked.has(requester) || [...requests.values()].some((r) => r.requester === requester && r.status === "pending")) return;
    const request: Request = { id: `r${requests.size}`, requester, status: "pending", ends: now + 60_000 };
    requests.set(request.id, request);
    tell(request);
    later(60_500, () => close(request, "closed"));
    if (chance(0.3)) later(between(100, 40_000), () => close(request, "cancelled"));
    if (chance(0.15)) later(between(100, 30_000), () => { if (request.status === "pending") start(request, false).connected = true; });
    if (chance(0.15)) later(between(100, 40_000), () => { if (request.call !== undefined) request.call.over = true; });
  });
  later(0, () => feed({ type: "start" }));
  for (let t = 200; t < 60_000; t += between(200, 2500)) later(t, () => {
    const pick = value();
    const drawn = card(state);
    const running = state.yes.answering;
    if (calm && running !== null && running.step !== "said") return;
    if (pick < 0.4 && drawn !== null) {
      tapped.set(drawn.request.id, now);
      feed({ type: "yes", requestId: drawn.request.id });
    } else if (pick < 0.45 && drawn !== null) {
      feed({ type: "notNow", requestId: drawn.request.id });
    } else if (pick < 0.52 && running !== null && running.step !== "said") {
      left.add(running.requestId);
      feed({ type: "cancel", requestId: running.requestId });
    } else if (pick < 0.65 && running?.step === "said") {
      feed({ type: "close", requestId: running.requestId });
    } else if (pick < 0.72) {
      online = !online;
      if (online) feed({ type: "online" });
    } else if (pick < 0.82) {
      slot = SLOTS[between(0, 3)]!;
      feed({ type: "callSlot", slot });
    } else if (pick < 0.86) {
      const who = ASKERS[between(0, 3)]!;
      blocked.add(who);
      const refusedBlock = chance(0.5);
      if (running !== null && running.from === who && running.step !== "said") left.add(running.requestId);
      // The call controller hears of the block too and ends the call that is being joined.
      if (running?.from === who && running.step === "joining" && running.joinSent) {
        const call = requests.get(running.requestId)!.call!;
        call.saidOver = call.over = true;
      }
      if (!refusedBlock) for (const request of requests.values()) if (request.requester === who) close(request, "closed");
      feed({ type: "blocked", accountId: who });
      if (refusedBlock) later(between(10, 3000), () => {
        blocked.delete(who);
        facts.unblocked++;
        feed({ type: "blockFailed", accountId: who });
      });
    }
  });

  while (queue.length > 0) {
    queue.sort((a, b) => a.at - b.at || a.order - b.order);
    const item = queue.shift()!;
    now = item.at;
    item.run();
    if (order > 5_000) { problem("no end"); break; }
  }
  const running = state.yes.answering;
  if (running !== null && running.step !== "said") problem(`stuck in ${running.step}`);
  if (Object.keys(state.yes.leaving).length > 0) problem("a clean-up never finished");
  return { problems: [...problems], facts };
}

describe(`the asked person's machine in ${RUNS} random runs`, () => {
  const all = Array.from({ length: RUNS }, (_, i) => simulate(i + 1));
  const total = (of: keyof (typeof all)[number]["facts"]) => all.reduce((sum, run) => sum + run.facts[of], 0);

  it("never says yes untapped, joins twice, ends a wrong call, hangs, or lets the asker wait without a bound", () => {
    expect(all.flatMap((run) => run.problems).slice(0, 10)).toEqual([]);
  });

  it("did meet what it is about", () => {
    const met = ["joined", "said", "ended", "over", "refused", "silent", "unblocked", "reads"] as const;
    for (const fact of met) expect(total(fact)).toBeGreaterThan(20);
  });
});
