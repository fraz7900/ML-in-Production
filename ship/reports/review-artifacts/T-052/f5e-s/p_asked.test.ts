// Review only (F5, O): the asked memory through the real app; named orders, then random ones against a simulated server.
import { action, begin, deferred, end, FRIEND, jsonResponse, LIST, ME, OFFER, phoneApp, press, request, SEND, type Phone } from "./phone";
beforeEach(() => begin());
afterEach(() => end());
const NEEDLES = ["They've already asked you", "You've sent a request", "Friend request sent", "You're already connected"];
const show = (q: Phone) => ({ offered: q.offered(), says: NEEDLES.filter((n) => q.app.text().includes(n)), tail: q.app.text().slice(-150) });

test("A1 their request is named by the list while mine is out; then mine fails", async () => {
  const q = await phoneApp(); const post = deferred<Response>(); q.answers.set(SEND, () => post.promise);
  try {
    await q.browse(); await q.visit(); await press(q.app, OFFER);
    q.data(LIST, { items: [request(FRIEND, ME)] }); await q.online(); const during = show(q);
    post.reject(new Error("offline")); await q.app.pass(); const failed = show(q);
    await q.online(); const next = show(q);
    console.log("A1", JSON.stringify({ during, failed, next }, null, 1));
  } finally { q.app.unmount(); }
});

test("A2 a list asked before the tap and answered after a failed send; a suspended send that the server kept", async () => {
  const q = await phoneApp();
  try {
    const list = deferred<Response>(); q.answers.set(LIST, () => list.promise);
    await q.browse(); await q.visit(); q.answers.set(SEND, () => jsonResponse({ error: "internal" }, 500)); await press(q.app, OFFER);
    const failed = q.offered(); list.resolve(jsonResponse({ items: [] })); await q.app.pass();
    const after = q.offered(); q.data(LIST, { items: [] });
    const post = deferred<Response>(); q.answers.set(SEND, () => post.promise); await press(q.app, OFFER);
    await q.suspend(); await q.lift(); q.data(LIST, { items: [request()] });
    post.resolve(jsonResponse(request(), 201)); await q.app.pass();
    await q.browse(); await q.visit();
    expect([failed, after, q.offered(), q.posts()]).toEqual([true, true, false, 2]);
  } finally { q.app.unmount(); }
});

/** What the server holds, and what the app has been told of it in this sign-in. */
async function walk(seed0: number) {
  let seed = seed0; const dice = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const q = await phoneApp(); const log: string[] = [];
  let server: "none" | "mine" | "theirs" | "friends" | "declined" = "none"; let told = false; let on = false;
  const posts: { d: ReturnType<typeof deferred<Response>>; era: number }[] = []; const lists: { d: ReturnType<typeof deferred<Response>>; body: unknown; names: boolean; era: number }[] = [];
  let era = 0; let holdList = false;
  const rows = () => (server === "mine" ? [request()] : server === "theirs" ? [request(FRIEND, ME)] : server === "friends" ? [request(dice(2) ? ME : FRIEND, dice(2) ? FRIEND : ME, "accepted")].map(() => request(FRIEND, ME, "accepted")) : server === "declined" ? [request(ME, FRIEND, "declined")] : []);
  q.answers.set(LIST, () => {
    const body = { items: rows() }; const names = server === "mine" || server === "friends";
    if (!holdList) return jsonResponse(body);
    const d = deferred<Response>(); lists.push({ d, body, names, era }); return d.promise;
  });
  q.answers.set(SEND, () => { const d = deferred<Response>(); posts.push({ d, era }); return d.promise; });
  const wrong: string[] = [];
  try {
    await q.browse(); await q.visit(); on = true; log.push("visit");
    for (let k = 0; k < 26; k += 1) {
      const act = [0,1,2,2,3,3,4,4,5,6,7,8,9,10][dice(14)]!;
      if (act <= 1) { if (!on) { log.push("visit"); await q.visit(); on = true; } else { log.push("back"); await press(q.app, "Back"); on = false; } }
      else if (act <= 3 && on && q.offered()) {
        log.push("tap"); const before = q.posts(); await press(q.app, OFFER);
        // A second hello while the server's yes of this sign-in was heard, and nothing was withdrawn since.
        if (told && q.posts() > before) wrong.push(`second hello after being told: ${log.join(" ")}`);
      } else if (act === 4 && posts.length > 0) {
        const one = posts.shift()!; const how = dice(3);
        const stored = server === "none" || server === "declined"; if (how !== 1 && stored) server = "mine";
        if (how === 2 || (how === 0 && !stored)) { log.push(stored ? "lost" : "conflict"); if (stored) one.d.reject(new Error("offline")); else { one.d.resolve(jsonResponse({ error: "conflict" }, 409)); } }
        else if (how === 1) { log.push("refused"); one.d.resolve(jsonResponse({ error: "internal" }, 500)); }
        else { log.push("sent"); one.d.resolve(jsonResponse(request(), 201)); if (one.era === era) told = true; }
        await q.app.pass();
      } else if (act === 5) { holdList = !holdList; log.push(holdList ? "hold" : "free"); }
      else if (act === 6 && lists.length > 0) { log.push("list"); const one = lists.splice(dice(lists.length), 1)[0]!; one.d.resolve(jsonResponse(one.body)); await q.app.pass(); }
      else if (act === 7) { log.push("online"); await q.online(); }
      else if (act === 8 && dice(2) === 0) { log.push("suspend"); await q.suspend(); await q.lift(); era += 1; on = false; await q.browse(); }
      else if (act === 9) { const next = (["none", "theirs", "friends", "declined"] as const)[dice(4)]!; if (server !== "friends") { server = next; told = false; log.push(`server:${next}`); } }
      if (told && on && q.offered()) wrong.push(`offered though told: ${log.join(" ")}`);
    }
    // Everything is answered, and the phone is online: what is offered is what the server would take.
    holdList = false; for (const one of posts.splice(0)) one.d.resolve(jsonResponse({ error: "internal" }, 500));
    for (const one of lists.splice(0)) one.d.resolve(jsonResponse(one.body)); await q.app.pass();
    if (!on) await q.visit(); await q.online(); await q.app.pass(7000); await q.online(); await q.app.pass();
    const want = server === "none" || server === "declined"; if (q.offered() !== want) wrong.push(`at rest offered=${q.offered()} server=${server}: ${log.join(" ")}`);
  } finally { q.app.unmount(); }
  return { wrong, log };
}
test("A3 random orders", async () => {
  const from = Number(process.env.SEED ?? 1); const wrong: string[] = []; const seen = new Map<string, number>();
  for (let s = from; s < from + Number(process.env.SEEDS ?? 60); s += 1) { const one = await walk(s * 7919); wrong.push(...one.wrong.map((w) => `${s}: ${w}`)); for (const l of one.log) seen.set(l, (seen.get(l) ?? 0) + 1); }
  console.log("A3", JSON.stringify([...seen]), wrong.length, wrong.slice(0, 12).join("\n"));
});
