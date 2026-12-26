// Review only (de22ac49): "Show more" against every reading that can be out, with a server that answers as the real one does
// (sorted by id, a page of three, the cursor is the last id of the page). The real app, the real React.
import { app, fakes, unfake, press, turn, jsonResponse } from "../a10/app";
beforeEach(() => fakes());
afterEach(() => unfake());
type Out = { line: string; ok: () => void; fail: () => void; done: boolean };
const FAILED = /went wrong|try again|connection|reach/i;
const ID = (c: string) => `acct_${c.repeat(22)}`;
const person = (c: string) => ({ accountId: ID(c), handle: `name_${c.toLowerCase()}${c.toLowerCase()}`, languages: ["en"], interests: ["music"] });
const START = ["J", "K", "M", "N", "P", "Q", "R", "S"];
const COMING = ["H", "G", "F"]; // each stands above all the others

async function search() {
  const a = await app(); const s = await a.start();
  const world = { people: [...START], coming: [...COMING] };
  const out: Out[] = []; let hold = false;
  const page = (line: string) => {
    const after = new URLSearchParams(line.split("?")[1] ?? "").get("cursor");
    const from = world.people.filter((c) => after === null || ID(c) > after);
    const items = from.slice(0, 3).map(person);
    return { items, nextCursor: from.length > 3 ? items.at(-1)!.accountId : null };
  };
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => line.startsWith("GET /v1/discovery") ? () => {
    const body = page(line); // the server reads when it is asked, the phone hears it later
    if (!hold) return jsonResponse(body);
    return new Promise<Response>((resolve, reject) => {
      const one: Out = { line, done: false, ok: () => { one.done = true; resolve(jsonResponse(body)); }, fail: () => { one.done = true; reject(new Error("offline")); } };
      out.push(one);
    });
  } : get(line);
  await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  hold = true;
  const enter = () => { const next = world.coming.shift(); if (next !== undefined) world.people.unshift(next); };
  const shown = () => { const text = s.text(); return world.people.filter((c) => text.includes(person(c).handle)); };
  /** Somebody who stands between two shown people and is not shown. */
  const missing = () => { const now = shown(); if (now.length === 0) return []; const from = world.people.indexOf(now[0]!); const to = world.people.indexOf(now.at(-1)!); return world.people.slice(from, to + 1).filter((c) => !now.includes(c)); };
  return { a, s, out, enter, shown, missing, end: () => s.render(null) };
}
test("S3: Browse is out, Show more is tapped, Browse answers first with one new person on top: nobody is missing", async () => {
  const q = await search();
  try {
    q.enter(); await press(q.s, "Browse"); await press(q.s, "Show more"); expect(q.out).toHaveLength(2);
    q.out[0]!.ok(); await turn(); q.out[1]!.ok(); await turn();
    console.log("S3 shown", q.shown().join(""), "missing", q.missing().join(""));
    expect(q.missing()).toEqual([]);
  } finally { q.end(); }
});
test("S2 again with this server: a refresh is out, Show more is tapped, the refresh answers first", async () => {
  const q = await search();
  try {
    q.enter(); await q.a.online(); await press(q.s, "Show more"); expect(q.out).toHaveLength(2);
    q.out[0]!.ok(); await turn(); q.out[1]!.ok(); await turn();
    console.log("S2 shown", q.shown().join(""), "missing", q.missing().join(""));
    expect(q.missing()).toEqual([]);
  } finally { q.end(); }
});
const OPS = ["browse", "more", "refresh"] as const;
type Op = (typeof OPS)[number];
const plans = (n: number): Op[][] => (n === 0 ? [[]] : plans(n - 1).flatMap((p) => OPS.map((op) => [...p, op])));
const orders = (n: number): number[][] => (n === 0 ? [[]] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, at) => [...o.slice(0, at), n - 1, ...o.slice(at)])));
for (const n of [2, 3]) {
  test(`every order of ${n} readings: no hole, a failure is said, the search goes on being read`, async () => {
    const bad = new Map<string, string[]>(); let cases = 0;
    const note = (what: string, where: string) => void bad.set(what, [...(bad.get(what) ?? []), where]);
    for (const plan of plans(n)) for (const order of orders(n)) for (let bits = 0; bits < 2 ** n; bits += 1) {
      cases += 1; const q = await search();
      const where = `${plan.join(">")} | answered in order ${order.join("")} | failed ${order.filter((i) => (bits >> i) & 1).join("") || "none"}`;
      try {
        const sentBy: Op[] = [];
        for (const op of plan) {
          q.enter(); const before = q.out.length;
          if (op === "browse") await press(q.s, "Browse"); else if (op === "more") await press(q.s, "Show more"); else await q.a.online();
          if (q.out.length > before) sentBy.push(op);
        }
        const first = q.out.length;
        let holeAt = "";
        for (const i of order.filter((one) => one < first)) {
          if ((bits >> i) & 1) q.out[i]!.fail(); else q.out[i]!.ok();
          await turn(); if (q.missing().length > 0 && holeAt === "") holeAt = `missing ${q.missing().join("")}`;
        }
        if (holeAt !== "") note(`hole: ${sentBy.includes("refresh") ? "with" : "without"} a refresh`, `${where}: ${holeAt}`);
        const allFailed = q.out.slice(0, first).every((_, i) => ((bits >> i) & 1) === 1);
        // A refresh that was made up meanwhile is a reading too: it fails as well before the question is put.
        if (allFailed) { for (let n = 0; n < 3; n += 1) { for (const one of q.out) if (!one.done) one.fail(); await turn(); } }
        if (allFailed && sentBy.some((op) => op !== "refresh") && !FAILED.test(q.s.text())) note("silent failure", where);
        for (const one of q.out) if (!one.done) one.ok();
        await turn(); for (const one of q.out) if (!one.done) one.ok(); await turn();
        if (q.shown().length <= 3) { const before = q.out.length; await q.a.online(); if (q.out.length === before) note("one page on the screen, but it is not read again", where); }
      } finally { q.end(); }
    }
    console.log(`${n} readings, ${cases} cases\n${[...bad].map(([what, all]) => `${what}: ${all.length}\n   ${all.slice(0, 6).join("\n   ")}`).join("\n")}`);
    expect([...bad.keys()]).toEqual([]);
  });
}
