// T-052 F7c delta review (O). r*: my own faults in the product. q*: the round 1 faults and the pause again (its reproductions).
const F7 = ["src/safety/erase/f7-clock", "src/safety/erase/f7-pairs", "src/safety/erase/f7-story"];
const CLOCK = ["src/safety/erase/f7-clock"];
const PAIRS = ["src/safety/erase/f7-pairs"];
const STORY = ["src/safety/erase/f7-story"];
// The older files that speak of the same thing: opening question; order and failing chats.
const OLDER = ["chat-step", "f6c.test", "f6b-hold", "f6c-d", "closings"].map((name) => `src/safety/erase/${name}`);

const STOP_AT_FAILURE = {
  file: "safety/erase/loop.ts",
  from: `          emit("erase_failed");
          // A step that throws after the budget expires has still failed: move the mark so it does not stall the queue.
          mark = { ended: candidate.ended, id: candidate.id };
          break;`,
  to: `          emit("erase_failed");
          return;`,
};
const NEWEST_FIRST = {
  file: "safety/erase/loop.ts",
  from: "       ORDER BY ${ended} ASC, f.id ASC\n       LIMIT $1`,",
  to: "       ORDER BY ${ended} DESC, f.id DESC\n       LIMIT $1`,",
};
const ASKED = (side) => `  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_${side})`;
const pause = (always) => [{
  file: "safety/erase/f7-clock.test.ts",
  from: "            expect(retained).toEqual(intact);",
  to: `            if (${always} || !(globalThis as { f7coPaused?: boolean }).f7coPaused) {
              (globalThis as { f7coPaused?: boolean }).f7coPaused = true;
              f7coMark(new URL("../../../../../../../data/f7c-o/pauses.txt", import.meta.url), "paused 300 ms\\n");
              await delay(300);
            }
            expect(retained).toEqual(intact);`,
}];

export const FAULTS = {
  // A block no longer ends the calls of the pair at once.
  r1: { tests: PAIRS, edits: [{
    file: "safety/routes.ts",
    from: "        await endLiveCall(db, deliver, services, call, now, { cause: \"blocked\", by: me, closeRoom: \"now\" });",
    to: "        void endLiveCall; void now; void call;",
  }] },
  // The last update forgets the language and the interest of the opening question.
  r2: { tests: F7, older: OLDER, edits: [{
    file: "safety/erase/chat-step.ts",
    from: "           opener_language = NULL,\n           opener_interest = NULL,\n",
    to: "",
  }] },
  // The newest due chat first, instead of the oldest.
  r3: { tests: CLOCK, older: OLDER, edits: [NEWEST_FIRST] },
  // The same, and a chat that fails ends the round: everything behind it waits.
  r4: { tests: CLOCK, older: OLDER, edits: [NEWEST_FIRST, STOP_AT_FAILURE] },
  // A clock set back moves the line back too: refused reports would be taken again.
  r5: { tests: [...CLOCK, "-t", "case 6"], edits: [{
    file: "safety/erase/line.ts", from: "SET line = GREATEST(j.line, j.target)", to: "SET line = j.target",
  }] },
  // The step fails for a reason of its own. Case 5 "erase" must not try that away.
  r6: { tests: [...CLOCK, "-t", "case 5: erase"], edits: [{
    file: "safety/erase/chat-step.ts",
    from: "  const batch = await transact(pool, async (db) => {",
    to: "  if (friendshipId) throw new Error(\"a fault of its own\");\n  const batch = await transact(pool, async (db) => {",
  }] },
  // The step hardly waits for a lock, so any writer beside it makes it fail.
  r7: { tests: [...CLOCK, "-t", "case 4|case 5"], edits: [{
    file: "safety/erase/chat-step.ts",
    from: "export const CHAT_ERASE_LOCK_TIMEOUT_MS = 250;", to: "export const CHAT_ERASE_LOCK_TIMEOUT_MS = 20;",
  }] },
  q1: { tests: [...CLOCK, "-t", "case 6"], edits: [{
    file: "safety/erase/ended.ts",
    from: "return `(${ended} < ${eraseLineSql} AND ${ended} <= statement_timestamp() - interval '48 hours')`;",
    to: "return `(${ended} < ${eraseLineSql})`;",
  }] },
  q2: { tests: [...CLOCK, "-t", "case 7"], edits: [STOP_AT_FAILURE] },
  qa: { tests: [...STORY, "-t", "deletes while suspended with"], edits: [{ file: "safety/erase/ended.ts", from: `${ASKED("a")},\n${ASKED("b")}\n`, to: `${ASKED("b")}\n` }] },
  qb: { tests: [...STORY, "-t", "deletes while suspended with"], edits: [{ file: "safety/erase/ended.ts", from: `${ASKED("a")},\n${ASKED("b")}\n`, to: `${ASKED("a")}\n` }] },
  // The pause of 300 ms of round 1, once: must be green. In every try: must be red after three.
  qp: { tests: [...CLOCK, "-t", "case 5: erase"], edits: pause(false) },
  qq: { tests: [...CLOCK, "-t", "case 5: erase"], edits: pause(true) },
};
