// T-041 S5c3b, Opus review: chosen orders on the real loop with virtual time; joins may fall INTO a question.
import { expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";

function world() {
  const occupancy = createOccupancy();
  const state = { sid: "r1" as string | null, live: true, down: false, twoRooms: false, people: [] as string[],
    duringRead: () => undefined as void, duringQuestion: () => undefined as void };
  let due = false;
  const services = {
    pool: {
      query: async () => { const rows = state.live ? [{ id: "c", room_sid: state.sid }] : []; state.duringRead(); return { rows }; },
      connect: async () => { due = true; throw new Error("due"); },
    },
    media: {
      rooms: async () => {
        if (state.down) throw new Error("LiveKit");
        return state.sid ? Array.from({ length: state.twoRooms ? 2 : 1 }, () => ({ name: "c" })) : [];
      },
      participants: async () => {
        const answer = state.people.map((identity) => ({ identity }));
        state.duringQuestion();
        return answer;
      },
    },
  } as unknown as Services;
  const look = async (second: number) => {
    due = false;
    await occupancy.pass(services, () => second * 1000).catch(() => undefined);
    return due;
  };
  const dueAt = async (from: number) => {
    for (let at = from; at <= 200; at += 3) if (await look(at)) return at;
    return Infinity;
  };
  const looks = async (from: number, to: number) => { for (let at = from; at <= to; at += 3) expect(await look(at), `due at ${at}`).toBe(false); };
  return { state, look, looks, dueAt, visit: (who: string) => occupancy.arrived("c", who) };
}
type World = ReturnType<typeof world>;
const once = (w: World, key: "duringRead" | "duringQuestion", action: () => void) => {
  w.state[key] = () => { w.state[key] = () => undefined; action(); };
};

it("two meet in the old room, the room is replaced, one comes back and stays alone: 30 s from the first look at the new room", async () => {
  const w = world();
  w.visit("a"); w.visit("b");
  w.state.people = ["a", "b"];
  await w.looks(0, 60);
  w.state.sid = "r2"; w.state.people = [];
  await w.looks(63, 63);
  w.visit("a"); w.state.people = ["a"];
  expect(await w.dueAt(66)).toBe(93);
});

it("both come back into the new room: never due while an answer shows both", async () => {
  const w = world();
  w.visit("a"); w.visit("b");
  w.state.sid = "r2";
  await w.looks(0, 27);
  w.visit("a"); w.visit("b"); w.state.people = ["a", "b"];
  await w.looks(30, 150);
  w.state.people = ["a"];
  expect(await w.dueAt(153)).toBe(183);
});

it("guard: a return into the new room while its first question is on its way starts no wait, and costs one look only", async () => {
  const w = world();
  w.visit("a");
  await w.looks(0, 3);
  w.state.sid = "r2";
  once(w, "duringQuestion", () => w.visit("a"));
  await w.looks(6, 6);
  expect(await w.dueAt(9)).toBe(39);
});

it("guard: joins into every question can hold back the start by one look for each person, not for ever", async () => {
  const w = world();
  w.visit("a"); w.visit("b");
  await w.looks(0, 0);
  w.state.sid = "r2";
  let turn = 0;
  w.state.duringQuestion = () => { w.visit(turn++ % 2 ? "b" : "a"); };
  expect(await w.dueAt(3)).toBe(39); // 3: a held back, 6: b held back, 9: starts
});

it("a return into the new room during a question does not end the wait that runs there", async () => {
  const w = world();
  w.visit("a");
  await w.looks(0, 3);
  w.state.sid = "r2";
  await w.looks(6, 12);
  once(w, "duringQuestion", () => w.visit("a"));
  expect(await w.dueAt(15)).toBe(36);
});

it("GAP: after more than 10 s without an answer, an answer that misses somebody just let into the new room starts no wait", async () => {
  const w = world();
  w.visit("a"); w.visit("b");
  await w.looks(0, 0);
  w.state.sid = "r2"; w.state.people = ["a"];
  await w.looks(3, 6); // a wait runs in r2
  w.state.down = true;
  await w.looks(9, 18);
  w.state.down = false;
  once(w, "duringQuestion", () => w.visit("b")); // b is let in; the answer on its way shows a alone
  await w.looks(21, 21);
  expect(await w.dueAt(24)).toBe(54); // the text: no wait starts with the answer of 21
});

it("both rooms listed at once: no answer; the count goes on within 10 s and begins anew after that", async () => {
  const w = world();
  w.visit("a");
  await w.looks(0, 9);
  w.state.twoRooms = true;
  await w.looks(12, 15);
  w.state.twoRooms = false;
  expect(await w.dueAt(18)).toBe(30);
});

it("no room, first room, repair (no room), second room: a return after each never moves the end", async () => {
  const w = world();
  w.state.sid = null;
  await w.looks(0, 0);
  w.state.sid = "r1"; w.visit("a");
  await w.looks(3, 6);
  w.state.sid = null;
  await w.looks(9, 9);
  w.state.sid = "r2"; w.visit("a");
  await w.looks(12, 15);
  w.visit("a");
  await w.looks(18, 36);
  w.visit("a");
  expect(await w.dueAt(39)).toBe(42);
});

it("an arrival during the read of a call not yet in it is kept, and is then a return", async () => {
  const w = world();
  w.state.live = false;
  once(w, "duringRead", () => { w.state.live = true; w.visit("a"); });
  await w.looks(0, 0);
  await w.looks(3, 27);
  w.visit("a");
  expect(await w.dueAt(30)).toBe(33);
});
