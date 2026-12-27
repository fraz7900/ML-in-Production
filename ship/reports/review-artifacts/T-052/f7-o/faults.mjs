// T-052 F7 review (O): the planted faults, none of them the author's. o1 to o4 are the four of the brief, x5 is an extra.
const F7 = ["src/safety/erase/f7-"];
const ALL = ["src/safety/erase/"];
export const FAULTS = {
  // Erased too early: only the line decides, not also 48 hours of the database clock (598). Matters when the clock was set
  // back by less than 24 hours: the line then stands ahead of clock - 48 h and the job goes on.
  o1: {
    file: "safety/erase/ended.ts", tests: F7, all: ALL,
    from: "return `(${ended} < ${eraseLineSql} AND ${ended} <= statement_timestamp() - interval '48 hours')`;",
    to: "return `(${ended} < ${eraseLineSql})`;",
  },
  // Never erased: one chat that fails ends the round and keeps its place, so everybody behind it waits for ever.
  o2: {
    file: "safety/erase/loop.ts", tests: F7, all: ALL,
    from: `          emit("erase_failed");
          // A step that throws after the budget expires has still failed: move the mark so it does not stall the queue.
          mark = { ended: candidate.ended, id: candidate.id };
          break;`,
    to: `          emit("erase_failed");
          return;`,
  },
  // A block told from a deletion: somebody who was blocked gets another answer than somebody whose friend is gone.
  o3: {
    file: "friends.ts", tests: F7, all: ALL,
    from: `if (friendship.removed_at || isBlocked || theirs !== "active") throw new HttpError(404, "not_found");`,
    to: `if (isBlocked) throw new HttpError(403, "blocked" as never);
  if (friendship.removed_at || theirs !== "active") throw new HttpError(404, "not_found");`,
  },
  // The chat of a barred person lost: a suspension that becomes a ban counts as an end for good, from its first day.
  o4: {
    file: "safety/erase/ended.ts", tests: F7, all: ALL,
    from: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(\n  ${friendship}.removed_at,",
    to: "export const endedForGoodAtSql = (friendship: string): string => `LEAST(\n  ${friendship}.removed_at,\n"
      + "  (SELECT min(a.barred_at) FROM accounts a WHERE a.status = 'banned' AND a.id IN (${friendship}.account_a, ${friendship}.account_b)),",
  },
  // Extra. Never erased, for one side only: a deletion while suspended is forgotten if D's id is the greater of the two.
  x5: {
    file: "safety/erase/ended.ts", tests: F7, all: ALL,
    from: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),\n"
      + "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)\n",
    to: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a)\n",
  },
};
