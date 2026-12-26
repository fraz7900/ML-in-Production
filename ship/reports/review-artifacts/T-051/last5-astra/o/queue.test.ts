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

test.each([false,true])("single page reconnect queued before stale paging, with Show more = %s",async more=>{
 const q=await search();try{
 q.enter();await press(q.s,"Browse"); // HJK, a new cursor
 q.enter();await q.a.online(); // GHJ now on the server, a one page refresh due
 expect(q.out).toHaveLength(1);
 if(more)await press(q.s,"Show more"); // from the old end M
 expect(q.out).toHaveLength(more?2:1);
 q.out[0].ok();await turn();
 if(more){q.out[1].ok();await turn()}
 for(const one of q.out)if(!one.done){one.ok();await turn()}
 console.log(q.out.map(o=>o.line),q.shown());
 expect(q.shown()).toEqual(["G","H","J"])
 }finally{q.end()}
});
