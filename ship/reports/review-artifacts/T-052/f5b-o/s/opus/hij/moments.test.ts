// Review only: a suspension at every moment of a connection's life; how long until the person learns it, awake and idle.
// Also a good person on short visits and on a network that cuts every 8 s: what is noticed.
import { begin, end, phone, dice, MIN } from "./phone";
beforeEach(begin);
afterEach(end);

test("suspended N ms after the opening, with a short and with a long wait behind it", async () => {
  const rows: string[] = [];
  for (const cuts of [0, 6]) for (const after of [500, 3_000, 9_500, 10_500, 60_000]) {
    const waits: number[] = [];
    for (let seed = 1; seed <= 12; seed += 1) {
      jest.spyOn(Math, "random").mockImplementation(dice(seed * 313 + after));
      const t = await phone(dice(seed));
      await t.run(12_000);
      if (cuts > 0) { t.w.lives = () => 2_000; t.mySockets().forEach((one) => { if (one.open) t.close(one); }); const at = t.openings.length; while (t.openings.length < at + cuts) await t.run(500); t.w.lives = () => Infinity; while (t.online()) await t.run(500); }
      else t.mySockets().forEach((one) => { if (one.open) t.close(one); });
      while (!t.online()) await t.run(500);
      await t.run(after);
      t.w.suspended = true;
      const from = Date.now();
      while (!t.barred() && Date.now() - from < 20 * MIN) await t.run(500);
      waits.push((Date.now() - from) / 1000);
      t.s.render(null);
    }
    rows.push(`${cuts} short connections before; suspended ${after / 1000} s after the opening: learns it after ${Math.min(...waits)} to ${Math.max(...waits)} s`);
  }
  console.log(rows.join("\n"));
}, 200_000);

test("ten visits of 6 s each on a good network, then a longer one: how long without live events", async () => {
  const rows: string[] = [];
  for (let seed = 1; seed <= 6; seed += 1) {
    jest.spyOn(Math, "random").mockImplementation(dice(seed * 17));
    const t = await phone(dice(seed));
    await t.run(12_000);
    const waits: number[] = [];
    for (let n = 0; n < 11; n += 1) {
      // Away: the phone closes the connection and the app stands still for ten minutes (no timer runs), then comes back.
      t.mySockets().forEach((one) => { if (one.open) t.close(one); });
      await t.sleep(10 * MIN);
      let without = 0;
      while (!t.online()) { await t.run(500); without += 500; }
      waits.push(without / 1000);
      await t.run(6_000);
    }
    rows.push(`waits for live events at each visit: ${waits.join(", ")} s`);
    t.s.render(null);
  }
  console.log(rows.join("\n"));
}, 200_000);
