// Questions 1, 2, 4 and 6 of the S6b1b review, on a real database (port 5433, own database).
// @ts-nocheck
import { eraseCallStep } from "@erase/call-step.js";
import { LATE, makeKit, ROOM, TABLES } from "./kit.ts";
import { eraseCallStep as oldCallStep } from "./old-call-step.ts";

const { world, sql, tapped, clean, loopOn, person, pair, request } = makeKit();

const cases = [
  ...TABLES.flatMap((t) => [
    [`one call held 2 h by ${t}, one free`, [LATE, ROOM], () => pair({ tag: "p", removed: 100, calls: [{ held: { [t]: 120 } }, {}] })],
    [`one call held 10 min by ${t}, one free`, [LATE], () => pair({ tag: "p", removed: 100, calls: [{ held: { [t]: 10 } }, {}] })],
    [`held 10 min by ${t} only`, [], () => pair({ tag: "p", removed: 100, calls: [{ held: { [t]: 10 } }] })],
    [`a LIVING pair, call held 2 h by ${t}`, [], () => pair({ tag: "p", calls: [{ held: { [t]: 120 } }] })],
    [`a pair ended 47 h ago, call held 2 h by ${t}`, [], () => pair({ tag: "p", removed: 47, calls: [{ held: { [t]: 120 } }] })],
    [`a pair with one side barred, held by ${t}`, [], () => pair({ tag: "p", a: ["barred"], calls: [{ held: { [t]: 120 } }], consent: true })],
    [`a live call of an ended pair, held 2 h by ${t}`, [ROOM], () => pair({ tag: "p", removed: 100, calls: [{ state: "accepted", held: { [t]: 120 } }] })],
    [`held 2 h by ${t}, and consent left`, [LATE, ROOM], () => pair({ tag: "p", removed: 100, consent: true, calls: [{ held: { [t]: 120 } }] })],
  ]),
  ["young cleanup and old provisioning on one call", [ROOM], () => pair({ tag: "p", removed: 100, calls: [{ held: { room_cleanup: 5, room_provisioning: 90 } }] })],
  ["a live call that no room holds", [LATE], () => pair({ tag: "p", removed: 100, calls: [{ state: "accepted" }] })],
  ["a finished inbox row does not hold", [LATE], async () => {
    await pair({ tag: "p", removed: 100, calls: [{}] });
    await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, state, received_at, completed_at) VALUES ('x', 'room_started', 0, 'done', now() - interval '3 hours', now())`);
  }],
  ["a pair ended by the deletion of one side, consent left", [LATE], () => pair({ tag: "p", b: ["closed", 100], consent: true })],
  ["a pair that ended, with nothing but its bare row",[], () => pair({ tag: "p", removed: 5000 })],
  ["a living pair with everything", [], () => pair({ tag: "p", consent: true, chatErased: false, calls: [{}] })],
  ["a request 59 h after its expiry", [], async () => { await pair({ tag: "p" }); await request("r", "p", 59); }],
  ["a request 61 h after its expiry, still 'pending', of living people", [LATE], async () => { await pair({ tag: "p" }); await request("r", "p", 61, "pending"); }],
  ["an account at day 28", [], () => person("d_a", "closed", 672)],
  ["an account at day 28.9", [], () => person("d_a", "closed", 695)],
  ["a suspended account that nobody deleted", [], () => person("d_a", "barred")],
  ["an account asked 700 h ago and lifted (closed) 10 h ago", [LATE], async () => { await person("d_a", "asked", 700);
    await sql("UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = now() - interval '10 hours' WHERE id = 'd_a'"); }],
  ["an account whose pair is still there", [LATE], () => pair({ tag: "p", b: ["closed", 700] })],
  ["an account held by room work alone", [LATE, ROOM], () => pair({ tag: "p", b: ["closed", 700], calls: [{ held: { room_cleanup: 600 } }] })],
];

it.each(cases)("words: %s", async (_name, said, make) => {
  await make();
  const run = await loopOn(world.pool);
  expect(await run.minute()).toEqual([...said].sort());
});

it("an account held only by a code, a session or the receipt's hash says late minute after minute", async () => {
  const MAKE = {
    code: "INSERT INTO invitations (code_hash, expires_at, after_account_id) VALUES (repeat('a', 64), now() - interval '26 hours', $1)",
    session: "INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (repeat('b', 64), $1, now() + interval '1 day')",
    hash: "INSERT INTO account_erasures (account_id, asked_at, due_at, sign_in_hash, sign_in_kept_until) VALUES ($1, now() - interval '700 hours', now(), repeat('c', 64), now())",
  };
  for (const [name, text] of Object.entries(MAKE)) {
    await person(name, "closed", 700);
    await sql(text, [name]);
    const run = await loopOn(world.pool);
    for (let i = 0; i < 3; i++) expect(await run.minute(), name).toEqual([LATE]);
    expect(await sql("SELECT erased_at FROM accounts WHERE id = $1", [name])).toEqual([{ erased_at: null }]);
    await clean();
  }
});

it("4: every statement of the call step is the same text as before", async () => {
  const texts = async (step, act) => {
    await act();
    const seen = [];
    // What is left of the second is another number each time.
    const result = await step(tapped((text, run) => { seen.push(text.replace(/^(SET LOCAL statement_timeout =) \d+$/, "$1 N")); return run(); }), "f_p");
    await clean();
    return { seen, result };
  };
  for (const calls of [[{}], [{ held: { room_cleanup: 5 } }], [{}, { held: { livekit_inbox: 5 } }], [{ held: { room_provisioning: 5 } }], []]) {
    const act = () => pair({ tag: "p", removed: 100, calls });
    const before = await texts(oldCallStep, act), after = await texts(eraseCallStep, act);
    expect(after).toEqual(before);
    expect(after.seen.some((text) => text.includes("livekit_inbox"))).toBe(true);
  }
});

it("6: a stop while the questions are asked: how many more are asked, and how long close() waits", async () => {
  const SLOW = 400;
  const report = {};
  for (const [mode, line] of [["chats", 48], ["all", 48], ["all", 100]]) {
    await sql("UPDATE erase_line SET line = now() - make_interval(hours => $1::int)", [line]);
    let after = 0, closing, began = 0, closed;
    const pool = Object.create(world.pool, { query: { value: async (text, values) => {
      if (closing) after++;
      else { began = performance.now(); closing = made.made.close().then(() => { closed = performance.now() - began; }); }
      await new Promise((go) => setTimeout(go, SLOW));
      return world.pool.query(text, values);
    } } });
    const made = await loopOn(pool, { mode });
    await made.minute();
    await closing;
    report[`${mode}, line at ${line} h`] = { askedAfterTheStop: after, closeWaitedMs: Math.round(closed) };
  }
  console.log("stop", JSON.stringify(report));
});
