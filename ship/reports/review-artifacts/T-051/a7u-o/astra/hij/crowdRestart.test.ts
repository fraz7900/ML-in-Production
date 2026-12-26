// Review only: a thousand phones when the server restarts, once and twice.
import { begin, end } from "./phone";
import { crowd } from "./crowd";
beforeEach(begin);
afterEach(end);

test("one quick restart, then a second one soon after the phones are back", async () => {
  const rows: string[] = [];
  for (const second of [0, 4_000, 8_000, 9_900, 12_000]) {
    const c = await crowd(second + 77);
    await c.pass(20_000);
    let from = Date.now();
    c.letGo();
    await c.pass(6_500); // all are back
    rows.push(`first restart: connections ${c.peak(c.tries, from)}; questions ${c.peak(c.questions, from)}; back ${c.open.size}`);
    if (second > 0) {
      await c.pass(second);
      from = Date.now();
      c.letGo();
      await c.pass(8_000, 250);
      rows.push(`   the second restart ${second / 1000} s after the last is back: connections ${c.peak(c.tries, from)}; back ${c.open.size}`);
      if (second < 9_000) {
        await c.pass(1_000);
        from = Date.now();
        c.letGo();
        await c.pass(10_000, 250);
        rows.push(`   a third: connections ${c.peak(c.tries, from)}`);
      }
    }
  }
  console.log(rows.join("\n"));
}, 200_000);
