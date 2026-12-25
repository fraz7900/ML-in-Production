
// ---- Round 1 of P6d (f185764e): the real factory, a stand-in server. A name with OPEN: what I expect and the code does not hold.
const THEIRS = req({ id: `treq_${"U".repeat(22)}`, requester: FRIEND, recipient: ME });
const OTHERS = req({ id: `treq_${"V".repeat(22)}`, requester: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never, recipient: ME });
const event = (type: string, request: object) => ({ v: 1, eventId: "evt", type, request }) as never;

async function putAway() {
  const t = world();
  const runtime = t.make()!;
  const model = createPracticeCard(runtime.answer, t.clock.setTimer);
  const spoken: (string | null)[] = [];
  let number = 0;
  const hear = () => { const view = model.get(); if (view.spokenNumber !== number) { number = view.spokenNumber; spoken.push(view.spoken); } };
  model.start();
  model.subscribe(hear);
  hear();
  t.bus.publish(event("talk.request.received", THEIRS));
  await elapse(t.clock, 10_000);
  hear();
  model.notNow(THEIRS.id);
  await settle();
  expect(runtime.answer.snapshot().card).toBeNull();
  t.lists.open = [THEIRS];
  const askThem = async () => { t.posts.conflict = true; expect(runtime.ask(CHOICE)).toBe(true); await elapse(t.clock, 10); };
  const shown = () => runtime.answer.snapshot().card?.id ?? null;
  return { ...t, runtime, model, spoken, askThem, shown };
}

it("the card comes back, once; put away again it stays away from lists, events, socket and foreground", async () => {
  const t = await putAway();
  await t.askThem();
  expect(t.shown()).toBe(THEIRS.id);
  await elapse(t.clock, 1_500);
  t.model.notNow(THEIRS.id);
  await settle();
  expect(t.shown()).toBeNull();
  t.runtime.online();
  t.runtime.foreground();
  t.bus.publish(event("talk.request.received", THEIRS));
  await elapse(t.clock, 2_000);
  expect(t.shown()).toBeNull();
});

it("asking somebody else whose 409 list also holds the put-away request does not bring it back", async () => {
  const t = await putAway();
  t.posts.conflict = true;
  t.runtime.ask({ ...CHOICE, to: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never });
  await elapse(t.clock, 50);
  expect(t.shown()).toBeNull();
});

it("a block before my ask, and a block after the card came back, keep it away", async () => {
  const t = await putAway();
  t.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as never);
  await t.askThem();
  expect(t.shown()).toBeNull();
  const u = await putAway();
  await u.askThem();
  expect(u.shown()).toBe(THEIRS.id);
  u.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as never);
  await u.askThem();
  await elapse(u.clock, 100);
  expect(u.shown()).toBeNull();
});

it("behind another card it waits, and comes when that one is gone", async () => {
  const t = await putAway();
  t.bus.publish(event("talk.request.received", OTHERS));
  await elapse(t.clock, 10_000);
  t.lists.open = [THEIRS, OTHERS];
  await t.askThem();
  expect([t.shown(), t.runtime.answer.snapshot().more]).toEqual([OTHERS.id, 1]);
  await elapse(t.clock, 1_500);
  t.model.notNow(OTHERS.id);
  await settle();
  expect(t.shown()).toBe(THEIRS.id);
});

it("after signing out nothing comes back", async () => {
  const t = await putAway();
  t.posts.conflict = true;
  t.runtime.ask(CHOICE);
  t.scope.close();
  await elapse(t.clock, 50);
  expect(t.shown()).toBeNull();
});

it("OPEN: the card that comes back is told to a screen reader", async () => {
  const t = await putAway();
  const before = t.spoken.length;
  await t.askThem();
  expect(t.shown()).toBe(THEIRS.id);
  expect(t.spoken.slice(before).filter((text) => text !== null)).toEqual([expect.stringContaining("asks for a practice call")]);
});

const machine = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const start = (): Step => ({ state: ANSWER_IDLE(ME), effects: [] });

it("OPEN: a put-away request that ended meanwhile is not drawn from the older list (a final word stays)", () => {
  const ended = { ...THEIRS, status: "closed" as const };
  const step = machine(start(), { type: "event", request: THEIRS, now: 0 }, { type: "notNow", requestId: THEIRS.id, now: 10 },
    { type: "event", request: ended, now: 15 }, { type: "askedAgain", request: THEIRS, now: 20 });
  expect(card(step.state)?.request.id ?? null).toBeNull();
});

it("OPEN: 'You can't accept while you are in another call' is not on the card that comes back", () => {
  const known = machine(start(), { type: "event", request: THEIRS, now: 0 });
  const inCall: Step = { ...known, state: { ...known.state, yes: { ...known.state.yes, inCall: THEIRS.id } } }; // what a 409 with that word leaves
  const step = machine(inCall, { type: "notNow", requestId: THEIRS.id, now: 10 }, { type: "askedAgain", request: THEIRS, now: 20_000 });
  expect(card(step.state)).toMatchObject({ request: { id: THEIRS.id }, inCall: false });
});
