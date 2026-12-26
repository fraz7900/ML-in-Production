// Review only (F5, O): the friend's profile opened again, up to the finished block; and random orders for the late thanks.
import { begin, deferred, ears, end, FIRST, FRIEND, jsonResponse, LIST, ME, OFFER, action, phoneApp, press, REPORT, request, THANKS, WARNING } from "./phone";
afterEach(() => end());
const BLOCKS = "POST /v1/blocks";

test.each([["mine", "failed"], ["theirs", "failed"], ["mine", "held"], ["theirs", "held"]])("R1 F-T-052-662: accepted request (%s), list %s at the second visit: the block goes through without the chat being named", async (who, second) => {
  begin("ios"); const said = ears(); const q = await phoneApp();
  try {
    q.data(LIST, { items: [who === "mine" ? request(ME, FRIEND, "accepted") : request(FRIEND, ME, "accepted")] });
    await q.chat(); await press(q.app, "Back"); await q.browse(); await q.visit();
    await press(q.app, "Block"); const first = [q.app.text().includes(WARNING), q.app.text().includes(FIRST), said.times(WARNING)];
    await press(q.app, "Go back"); await press(q.app, "Back");
    q.answers.set(LIST, () => (second === "failed" ? Promise.reject(new Error("offline")) : deferred<Response>().promise)); q.answers.set(BLOCKS, () => new Response(null, { status: 204 }));
    await q.visit(); const line = q.app.text().includes("You'll be friends when they accept"); const hello = q.offered();
    await press(q.app, "Block"); const again = [q.app.text().includes(WARNING), q.app.text().includes(FIRST), said.times(WARNING)];
    await press(q.app, "Block");
    console.log("R1", JSON.stringify({ who, second, first, again, hello, falseLine: line, blocked: q.sent.filter((s) => s === BLOCKS).length, friendsKnown: q.sent.filter((s) => s === "GET /v1/friendships").length }));
    expect([...first.slice(0, 2), ...again.slice(0, 2)]).toEqual([true, true, true, true]);
  } finally { q.app.unmount(); }
});

const dice = (seed: number) => { let s = seed; return (n: number) => { s = (s * 48271) % 2147483647; return s % n; }; };
test("R2 random orders: each late thanks is drawn in one stretch and said once", async () => {
  const wrong: string[] = []; const seen: Record<string, number> = {}; const told: Record<string, number> = {};
  for (let seed = 1; seed <= 40; seed += 1) {
    begin("ios"); const said = ears(); const base = said.times(THANKS); const q = await phoneApp(); const roll = dice(seed * 7919); const log: string[] = [];
    let at: "list" | "profile" = "list", form = false, out: ReturnType<typeof deferred<Response>> | null = null, late = 0, stretches = 0, was = false;
    q.answers.set(REPORT, () => { out = deferred<Response>(); return out.promise; });
    const look = () => { const now = q.app.text().includes(THANKS); if (now && !was) stretches += 1; was = now; };
    try {
      await q.browse();
      for (let k = 0; k < 16; k += 1) {
        const what = roll(6); let did = "";
        if (at === "list" && what < 4) { did = "visit"; await q.visit(roll(2) === 0 ? "quiet_owl" : "slow_hare"); at = "profile"; form = action(q.app, "Hate") !== undefined; }
        else if (at === "profile" && !form && what < 3) { did = "open"; await press(q.app, "Report"); form = true; }
        else if (at === "profile" && form && what < 2 && out === null) { did = "send"; await press(q.app, "Hate"); await press(q.app, "Send report"); if (out === null) did = "not sent"; }
        else if (at === "profile" && form && what === 2) { did = "close"; await press(q.app, "Report"); form = false; }
        else if (at === "profile" && what === 3) { did = "back"; await press(q.app, "Back"); at = "list"; form = false; }
        else if (out !== null && what > 3) { did = form ? "answer beside form" : "answer"; const before = q.app.text().includes(THANKS); const mark = said.times(THANKS); (out as { resolve: (r: Response) => void }).resolve(new Response(null, { status: 204 })); out = null; await q.app.pass(); form = at === "profile" && action(q.app, "Hate") !== undefined; late += 1; void before; void mark; }
        if (did === "") continue;
        look(); log.push(`${did}${was ? "*" : ""}`); seen[did] = (seen[did] ?? 0) + 1;
      }
      const n = said.times(THANKS) - base; told[`${late} late: ${stretches} stretches, said ${n}`] = (told[`${late} late: ${stretches} stretches, said ${n}`] ?? 0) + 1;
      if (stretches > late || n > late || (stretches !== n)) wrong.push(`${seed}: late ${late} stretches ${stretches} said ${n}: ${log.join(", ")}`);
    } finally { q.app.unmount(); end(); }
  }
  console.log("R2", JSON.stringify(seen), JSON.stringify(told), "wrong", wrong.length, wrong.slice(0, 6));
});
void OFFER; void jsonResponse;
