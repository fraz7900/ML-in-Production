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


test("queued refresh around browse and paging",async()=>{
 for(const order of [[0,1],[1,0]])for(const when of [0,1,2])for(const fail of [0,1,2,3]) {
 const q=await search();try{
 q.enter();await press(q.s,"Browse");q.enter();if(when===0)await q.a.online();await press(q.s,"Show more");
 if(when===1)await q.a.online();
 for(const i of order){if(fail & (1<<i)) q.out[i].fail();else q.out[i].ok();await turn();if(when===2&&i===order[0])await q.a.online()}
 const n=q.out.length; expect(n).toBeLessThanOrEqual(3);
 for(const o of q.out.slice(2)){o.ok();await turn()}
 expect(q.out).toHaveLength(n);expect(q.missing()).toEqual([]);
 if(order[0]===0&&!(fail&1)){expect(n).toBe(3);expect(q.shown()).toEqual(["G","H","J"])}
 }finally{q.end()}
 }
})
