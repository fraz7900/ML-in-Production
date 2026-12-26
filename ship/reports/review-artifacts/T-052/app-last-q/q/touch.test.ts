// Review only: the finger helper of A7m on the real Pressable, with React Native's own order of events.
import { app, fakes, unfake, press, turn, pass, DEL, no } from "../a10/app";
import { finger, readerClick } from "./finger";

beforeEach(() => fakes());
afterEach(() => unfake());

/** The question "Delete for good", just opened. Its guard is 500 ms. */
async function question() {
  const a = await app();
  const s = await a.start();
  await press(s, "Settings");
  const t0 = performance.now();
  await press(s, "Delete my account");
  const get = () => s.button("Delete for good")!.props;
  const until = async (ms: number) => { const left = ms - (performance.now() - t0); if (left > 0) await pass(left); };
  const f = finger(get);
  return { a, s, f, get, until, early: () => expect(performance.now() - t0).toBeLessThan(500), done: async (sent: number) => { await turn(); const n = a.count(DEL); s.render(null); expect(n).toBe(sent); } };
}

test("a plain tap inside the guard does nothing", async () => { const q = await question(); q.f.down(); q.early(); q.f.up(); await q.done(0); });
test("a plain tap after the guard deletes once", async () => { const q = await question(); await q.until(520); q.f.down(); q.f.up(); await q.done(1); });
test("held from inside to after the guard: nothing", async () => { const q = await question(); q.f.down(); q.early(); await q.until(700); q.f.up(); await q.done(0); });
test("off and back once", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.off(); await q.until(700); q.f.on(); q.f.up(); await q.done(0); });
test("off and back five times", async () => { const q = await question(); q.f.down(); q.early(); for (let n = 0; n < 5; n += 1) { await pass(140); q.f.off(); await pass(40); q.f.on(); } q.f.up(); await q.done(0); });
test("begun after the guard, off and back: deletes once", async () => { const q = await question(); await q.until(520); q.f.down(); await pass(150); q.f.off(); await pass(50); q.f.on(); await pass(20); q.f.up(); await q.done(1); });
test("a second finger after the guard does not help the first", async () => { const q = await question(); q.f.down(); q.early(); await q.until(600); q.f.second(); q.f.secondUp(); q.f.up(); await q.done(0); });
test("after a refused tap the next tap deletes", async () => { const q = await question(); q.f.down(); q.early(); q.f.up(); await q.until(600); q.f.down(); q.f.up(); await q.done(1); });
test("lifted outside, then a new tap deletes", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.off(); q.f.upOutside(); await q.until(700); q.f.down(); q.f.up(); await q.done(1); });
test("cancelled, then a new tap deletes", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.cancel(); await q.until(700); q.f.down(); q.f.up(); await q.done(1); });

describe("nothing of a touch that ended without a tap is left for a screen reader's activation", () => {
  test("quick cancel (under 130 ms)", async () => { const q = await question(); q.f.down(); q.early(); q.f.cancel(); await q.until(900); readerClick(q.get()); await q.done(1); });
  test("cancel after 170 ms", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.cancel(); await q.until(900); readerClick(q.get()); await q.done(1); });
  test("slid off and lifted outside", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.off(); q.f.upOutside(); await q.until(900); readerClick(q.get()); await q.done(1); });
  test("taken over by another part of the app", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.takenOver(); await q.until(900); readerClick(q.get()); await q.done(1); });
  test("two fingers whose ends come as one event", async () => { const q = await question(); q.f.down(); q.early(); await pass(170); q.f.second(); q.f.off(); q.f.upOutside(); await q.until(900); readerClick(q.get()); await q.done(1); });
  test("no touch at all, after the guard", async () => { const q = await question(); await q.until(520); readerClick(q.get()); await q.done(1); });
  test("no touch at all, inside the guard", async () => { const q = await question(); q.early(); readerClick(q.get()); await q.done(0); });
});
void no;
