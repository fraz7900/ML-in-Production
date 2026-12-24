

/** Question 3: random walks over both phones; words, button, microphone and lines are checked after every step. */
const random = (seed: number) => () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
  return seed / 4_294_967_296;
};
const ALL = [READY_TEXT, REFUSED_TEXT, BLOCKING_TEXT, BLOCK_UNKNOWN_TEXT, BLOCK_CABLE_TEXT, CHECKING_TEXT, STILL_CHECKING_TEXT];

const rest = { unknown: 0, known: 0 };

async function walk(seed: number): Promise<string[]> {
  const roll = random(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(roll() * items.length)]!;
  const w = await world(roll() < 0.5 ? "event" : "room");
  const problems: string[] = [];
  const steps: string[] = [];
  const history = { a: [] as string[], b: [] as string[] };
  const cut = { a: false, b: false };
  const pending = { a: 0, b: 0 };
  const mounted = { a: true, b: true };
  const open = { a: false, b: false };
  const own: Record<"a" | "b", unknown> = { a: null, b: null };
  for (const side of ["a", "b"] as const) {
    const phone = w[side];
    const [me, peer] = side === "a" ? [A, B] : [B, A];
    const consent = phone.api.consent;
    phone.api.consent = async (signal) => {
      if (cut[side]) throw new ApiError("network", 0);
      return consent(signal);
    };
    const apply = phone.api.block;
    // What this phone's own Blocks came to: `open` may still succeed or may have succeeded unheard.
    phone.api.block = own[side] = async () => {
      const mode = pick(["ok", "ok", "slow", "no", "lost line", "lost", "late"] as const);
      if (mode === "lost line" || mode === "lost" || mode === "late") open[side] = true;
      steps.push(`  block mode ${mode}`);
      pending[side] += 1;
      const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1_000));
      try {
        if (mode === "no") throw new ApiError("rate_limited", 429);
        if (mode === "lost line") throw new ApiError("network", 0);
        if (mode === "slow") await pause(7);
        if (mode === "late") {
          setTimeout(() => {
            void apply();
            mockSockets.get(me)?.({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: peer } as never);
          }, 36_000);
          await pause(30);
          throw new ApiError("network", 0);
        }
        await apply();
        if (mode === "lost") throw new ApiError("network", 0);
      } finally {
        pending[side] -= 1;
      }
    };
  }
  const check = (final = false) => {
    for (const side of ["a", "b"] as const) {
      const phone = w[side];
      const bad = (what: string) => problems.push(`seed ${seed} ${side}: ${what}\n    ${steps.slice(-14).join("\n    ")}`);
      const snapshot = phone.runtime.controller.snapshot();
      const live = phone.mic.tracks.some((track) => track.live);
      if (live && (snapshot.phase === "ended" || snapshot.phase === "idle")) bad("microphone on without a call");
      history[side].push(...phone.took());
      if (!mounted[side]) continue;
      const words = phone.words();
      const button = phone.button();
      const said = ALL.filter((text) => words.includes(text));
      if ((button !== undefined) !== words.includes(READY_TEXT)) bad(`button ${button} with ${JSON.stringify(words)}`);
      if (said.length > 1) bad(`two sentences ${JSON.stringify(words)}`);
      if (words.includes(REFUSED_TEXT) && w.friends()) bad("says refused although the server allows calls");
      if (phone.api.block !== own[side]) bad("the wrap of the request stayed behind");
      const unknown = words.includes(BLOCK_UNKNOWN_TEXT) || words.includes(BLOCK_CABLE_TEXT);
      const box = phone.box();
      if (box !== "" && phone.overlay() === undefined && !unknown && !words.includes(BLOCKING_TEXT)) bad(`box ${box} with ${JSON.stringify(words)}`);
      if (unknown && !open[side]) bad("not known, although every Block of this phone has a clear answer");
      if (unknown && button !== undefined) bad("Call offered while a Block is not known");
      if (words.includes(BLOCKING_TEXT) && pending[side] === 0) bad("Blocking… without a Block under way");
      if (live && phone.overlay() === undefined) bad("microphone on without a call screen");
      if (final && phone.overlay() === undefined) {
        if (unknown) rest.unknown += 1;
        else rest.known += 1;
        if (!unknown && w.friends() !== (button !== undefined)) bad(`at rest: friends ${w.friends()}, button ${button}, ${JSON.stringify(words)}`);
        if (!unknown && w.friends() === words.includes(REFUSED_TEXT)) bad(`at rest: friends ${w.friends()}, ${JSON.stringify(words)}`);
      }
    }
  };
  const remount = async (side: "a" | "b", background: boolean) => {
    appState.currentState = background ? "background" : "active";
    w[side].unmount();
    mounted[side] = false;
    if (background && w[side].mic.tracks.some((track) => track.live)) problems.push(`seed ${seed} ${side}: microphone on after the screen went in the background`);
    await jest.advanceTimersByTimeAsync(Math.floor(roll() * (background ? 5_000 : 900)));
    appState.currentState = "active";
    w[side].mount();
    mounted[side] = true;
    await settle();
  };
  for (let index = 0; index < 45; index += 1) {
    const side = pick(["a", "b"] as const);
    const phone = w[side];
    const peer = side === "a" ? B : A;
    const shown = phone.overlay();
    const actions = shown === undefined ? [] : (shown.props.model as { actions: { key: string }[] }).actions.map((action) => action.key);
    const choices: string[] = ["wait", "wait", "long", "cable", "remount", "remount in the background", "peer", "peer"];
    if (phone.button() !== undefined && shown === undefined) choices.push("call", "call", "call", "call");
    for (const key of actions) choices.push(`tap ${key}`, ...(key === "accept" ? ["tap accept", "tap accept", "tap accept"] : []));
    if (shown !== undefined && shown.props.safety !== null) choices.push("block");
    if (safetyOutboxFor(phone.scope)!.getSnapshot().length > 0) choices.push("try again", "close the box");
    const step = pick(choices);
    steps.push(`${side} ${step} [${phone.runtime.controller.snapshot().phase}]`);
    if (step === "wait") await wait(1 + Math.floor(roll() * 4));
    else if (step === "long") await wait(35);
    else if (step === "cable") cut[side] = !cut[side];
    else if (step === "remount") await remount(side, false);
    else if (step === "remount in the background") await remount(side, true);
    else if (step === "call") phone.call();
    else if (step === "block") void phone.block()(peer);
    else if (step === "try again") void safetyOutboxFor(phone.scope)!.retry(peer, (id) => phone.runtime.controller.blockPeer(id));
    else if (step === "close the box") safetyOutboxFor(phone.scope)!.dismiss(peer);
    else if (step === "peer") for (const id of [A, B]) { if (w.rooms.get(id)!.at(-1)?.connected) w.rooms.get(id)!.at(-1)!.setPeer(roll() < 0.8); }
    else phone.tap(step.slice(4));
    await settle();
    check();
    await wait(1);
    check();
  }
  // Everything whole again: both screens there, the cable in, the calls ended, nothing under way.
  cut.a = cut.b = false;
  await wait(80);
  for (const side of ["a", "b"] as const) {
    const live = w[side].runtime.controller.snapshot();
    if (live.phase !== "idle" && live.phase !== "ended") w[side].runtime.controller.hangUp(live.gen, live.callId);
    await settle();
    w[side].close();
  }
  await wait(40);
  steps.push("at rest");
  check(true);
  // Each call's lines: one number, one beginning, at most one "connected", one end, in this order.
  for (const side of ["a", "b"] as const) {
    const phases = history[side].filter((line) => /^(calling|ringing|connecting|connected|ended) /.test(line)).map((line) => line.split(" "));
    let number = 0;
    let seen: string[] = [];
    const done = () => {
      if (number > 0 && !/^(calling|ringing)( connecting)?( connected)? ended$/.test(seen.join(" "))) problems.push(`seed ${seed} ${side}: lines of call ${number}: ${seen.join(" ")}\n    ${history[side].join(" | ")}`);
    };
    for (const [phase, c] of phases) {
      if (Number(c) !== number) {
        done();
        if (Number(c) !== number + 1) problems.push(`seed ${seed} ${side}: call ${c} after ${number}`);
        number = Number(c);
        seen = [];
      }
      seen.push(phase!);
    }
    done();
    const all = history[side].join(" | ");
    const blocked = history[side].filter((line) => line.startsWith("blocked"));
    for (const line of blocked) if (!history[side].slice(0, history[side].indexOf(line)).includes(line.replace("blocked", "tap block"))) problems.push(`seed ${seed} ${side}: ${line} without its tap\n    ${all}`);
    if (new Set(blocked).size !== blocked.length) problems.push(`seed ${seed} ${side}: blocked twice for one call\n    ${all}`);
    const readings = new Map<string, number[]>();
    for (const line of history[side]) if (line.startsWith("reading")) readings.set(line.split(" ")[1]!, [...(readings.get(line.split(" ")[1]!) ?? []), Number(line.split(" ")[2])]);
    for (const [c, s] of readings) if (s.slice(0, -1).some((value, index) => value !== (index + 1) * 5) || s.at(-1)! - (s.at(-2) ?? 0) > 5) problems.push(`seed ${seed} ${side}: readings of a call off the 5 s\n    call ${c}: ${s.join(",")}`);
  }
  // The session ends: nothing more is written, no timer is left, and the controller has its own actions again.
  w.a.scope.close();
  w.b.scope.close();
  await settle();
  w.a.took();
  w.b.took();
  w.a.unmount();
  w.b.unmount();
  await wait(50);
  if (w.a.took().length + w.b.took().length > 0) problems.push(`seed ${seed}: lines after the session\n`);
  if (jest.getTimerCount() > 0) problems.push(`seed ${seed}: ${jest.getTimerCount()} timers left\n`);
  return problems;
}

test("random walks", async () => {
  const from = 1;
  const problems: string[] = [];
  for (let seed = from; seed < from + 1500; seed += 1) {
    try {
      problems.push(...(await walk(seed)));
    } catch (error) {
      problems.push(`seed ${seed}: threw ${(error as Error).stack?.slice(0, 600)}`);
    }
    jest.clearAllTimers();
  }
  const kinds = new Map<string, number>();
  for (const problem of problems) {
    const kind = problem.split("\n")[0]!.replace(/^seed \d+ ?[ab]?: /, "");
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  console.info(JSON.stringify([rest, ...kinds], null, 1));
  expect(problems.slice(0, 8).join("\n\n")).toBe("");
}, 300_000);
