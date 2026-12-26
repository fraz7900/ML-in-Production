// Review only: a thousand phones after a server restart; waits as in eventSocket.ts and authController.ts at 39e70e17.
// Arrivals of connection attempts, of refreshes that follow an opening, and of status questions, per second.
const FIRST = 1000; const CAP = 30000; const SHARE = 0.5;
const run = (down, scatter, firstQuestion, phones = 1000) => {
  const attempts = []; const opened = []; const status = [];
  for (let n = 0; n < phones; n += 1) {
    let backoff = FIRST; let at = 0; let failed = 0; let watch = null; let end = null;
    status.push(0); // onOffline asks at the closing itself
    for (;;) {
      const extra = backoff === FIRST ? Math.floor(Math.random() * scatter) : 0;
      at += backoff - Math.floor(Math.random() * backoff * SHARE) + extra;
      backoff = Math.min(backoff * 2, CAP);
      attempts.push(at);
      if (at >= down) { opened.push(at); end = at; break; }
      failed += 1;
      if (failed === 3) watch = at + Math.floor(Math.random() * firstQuestion);
    }
    for (; watch !== null && watch < end; watch += 300000 + Math.random() * 120000) status.push(watch);
  }
  const peak = (list, from = -1) => { const by = new Map(); for (const t of list) if (t > from) by.set(Math.floor(t / 100), (by.get(Math.floor(t / 100)) ?? 0) + 1); let most = 0; for (const start of by.keys()) { let sum = 0; for (let k = 0; k < 10; k += 1) sum += by.get(start + k) ?? 0; most = Math.max(most, sum); } return most; };
  const sorted = [...opened].sort((x, y) => x - y);
  return { down, "attempts/s": peak(attempts), "openings/s": peak(opened), "questions at 0": status.filter((t) => t === 0).length, "later questions/s": peak(status, 0), "median back after server": Math.round(sorted[phones / 2] - down), "last back after server": Math.round(sorted.at(-1) - down) };
};
for (const [name, scatter, question] of [["before A7f", 0, 1], ["A7f", 5000, 10000]]) {
  console.log(name);
  console.table([200, 2000, 5000, 10000, 20000, 30000, 60000, 180000].map((down) => run(down, scatter, question)));
}
