// Review only: a thousand phones, the server stops for an hour and comes back.
import { begin, end, MIN } from "./phone";
import { crowd } from "./crowd";
beforeEach(begin);
afterEach(end);

test("an hour without a server, and its return", async () => {
  const c = await crowd(4711);
  await c.pass(20_000);
  const from = Date.now();
  c.server.up = false;
  c.letGo();
  await c.pass(MIN);
  const rows = [`stops: first 15 s: questions ${c.peak(c.questions, from, from + 15_000)}`, `   the first minute: questions ${c.peak(c.questions, from, from + MIN)}; connections ${c.peak(c.tries, from, from + MIN)}`];
  await c.pass(59 * MIN, 5_000);
  rows.push(`   the hour: ${(c.questions.filter((at) => at >= from).length / 1000).toFixed(1)} questions and ${(c.tries.filter((at) => at >= from).length / 1000).toFixed(1)} connections for each phone; minutes 10 to 60: questions ${c.peak(c.questions, from + 10 * MIN, from + 60 * MIN)}`);
  const back = Date.now();
  c.server.up = true;
  await c.pass(MIN);
  rows.push(`is back: connections ${c.peak(c.tries, back)}; opened ${c.peak(c.opened, back)}; questions ${c.peak(c.questions, back)}; open ${c.open.size}`);
  console.log(rows.join("\n"));
}, 200_000);
