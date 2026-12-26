// Review only, T-048 A7i: random orders with connections that live 0 to 20 s, sleep, a clock set back or forward, returns,
// a suspension and its lift at every moment, answers lost or late. CLOCK=0 leaves the date alone.
import { phone2, dice, MIN, el } from "./phone2";

export const orders2 = async (first: number, rounds: number) => {
  const wrong: string[] = []; const stories: { wait: number; story: string }[] = [];
  let connected = 0; let connectedStory = ""; let rest = 0; let restStory = ""; let learned = 0; let offline = 0; let offlineStory = "";
  let busiest = 0; let least = Infinity; let beside = 0; let active = 0; const clocks = process.env.CLOCK !== "0";
  for (let seed = first; seed < first + rounds; seed += 1) {
    const roll = dice(seed * 7919 + 13);
    jest.spyOn(Math, "random").mockImplementation(dice(seed * 1009 + 7));
    const t = await phone2(roll); const story: string[] = [];
    let since: number | null = null; let wasOnline = false; let clean = true; let without = 0; let was = false;
    const watch = () => {
      const good = t.w.net === "up" && t.w.lose === 0 && t.w.slow() <= 100;
      if (!good) clean = false;
      if (since !== null && t.barred()) {
        const wait = el() - since; learned += 1; since = null;
        if (clean) { stories.push({ wait, story: story.slice(-7).join(" > ") });
          if (wasOnline && wait > connected) { connected = wait; connectedStory = `seed ${seed}: ${story.slice(-7).join(" > ")}`; }
          if (!wasOnline && wait > rest) { rest = wait; restStory = `seed ${seed}: ${story.slice(-7).join(" > ")}`; } }
      }
      // An active person is shut out only by an answer to a question that was asked while they were suspended.
      if (t.barred() && !was && !t.w.suspended) { const last = t.asked.filter((one) => one.done !== null && one.suspended).at(-1); active += 1; const denied = t.all.filter((one) => one.denied).at(-1)?.at ?? -1; const from = Math.max(last?.at ?? -1, denied); if (from < 0 || t.openings.some((at) => at > from)) wrong.push(`seed ${seed}: active and barred by an old answer (question ${last?.at}, 403 asked ${denied}, last opening ${t.openings.at(-1)}, now ${el()}):${story.slice(-7).join(" > ")}`); }
      was = t.barred();
      if (good && !t.w.suspended && !t.barred() && t.w.events === "up" && t.w.lives() === Infinity && !t.online()) { without += 500; if (without > offline) { offline = without; offlineStory = `seed ${seed}: ${story.slice(-7).join(" > ")}`; } } else without = 0;
    };
    for (let n = 0; n < 24; n += 1) {
      const pick = roll();
      if (pick < 0.2) { if (!t.w.suspended) { t.w.suspended = true; if (!t.barred()) { since = el(); wasOnline = t.online(); clean = true; } story.push(`SUSPENDED (${wasOnline ? "connected" : "not connected"})`); } else { t.w.suspended = false; since = null; story.push("lifted"); } }
      else if (pick < 0.38) { const lives = roll() < 0.3 ? Infinity : Math.floor(roll() * 20_000); t.w.lives = () => lives; story.push(`lives ${lives}`); }
      else if (pick < 0.44) { t.w.events = t.w.events === "up" ? "refused" : "up"; story.push(`events ${t.w.events}`); }
      else if (pick < 0.48) { t.w.net = t.w.net === "up" ? "down" : "up"; story.push(`net ${t.w.net}`); }
      else if (pick < 0.52) { t.w.lose = t.w.lose === 0 ? 0.5 : 0; story.push(`lose ${t.w.lose}`); }
      else if (pick < 0.57) { const slow = [50, 50, 3_000, 9_500, 12_000][Math.floor(roll() * 5)]!; t.w.slow = () => slow; story.push(`slow ${slow}`); }
      else if (pick < 0.66) { t.cut(); story.push("cut"); }
      else if (pick < 0.76 && clocks) { const ms = [-60 * MIN, -MIN, MIN, 60 * MIN][Math.floor(roll() * 4)]!; t.date(ms); story.push(`date ${ms / 1000}`); if (roll() < 0.5) { await t.front(); story.push("return"); } }
      else if (pick < 0.95) { await t.front(); story.push("return"); }
      else if (t.barred()) { void t.owner.auth.checkAccount(); story.push("check again"); }
      await t.run([500, 2_000, 7_000, 15_000, 70_000, 3 * MIN][Math.floor(roll() * 6)]!, watch);
    }
    Object.assign(t.w, { net: "up", lose: 0, slow: () => 50, events: "up", lives: () => Infinity }); story.push("at rest");
    await t.run(8 * MIN, watch);
    if (t.w.suspended && !t.barred()) wrong.push(`seed ${seed}: suspended and not told: ${story.slice(-8).join(" > ")}`);
    await t.run(61_000); await t.front(); await t.run(12_000);
    if (t.barred() !== t.w.suspended) wrong.push(`seed ${seed}: shows ${t.barred()}, is ${t.w.suspended}: ${story.slice(-8).join(" > ")}`);
    const free = t.asked.filter((one) => !one.barred);
    beside += free.filter((one) => one.others > 0).length;
    for (const { at } of free) busiest = Math.max(busiest, free.filter((one) => one.at >= at && one.at < at + 60 * MIN).length);
    free.slice(1).forEach((one, n) => { least = Math.min(least, one.at - free[n]!.at); });
    if (t.s.errors.length > 0) wrong.push(`seed ${seed}: threw ${String(t.s.errors[0])}`);
    t.s.render(null);
  }
  const longest = stories.sort((a, b) => b.wait - a.wait).slice(0, 4).map(({ wait, story }) => `   ${wait / 1000} s: ${story}`).join("\n");
  console.log(`rounds ${rounds}; learned ${learned}; the network good: longest wait of one who was connected ${connected / 1000} s (${connectedStory}); not connected ${rest / 1000} s (${restStory})\n${longest}\nlongest without live events while all is good ${offline / 1000} s (${offlineStory})\nquestions while not barred: busiest hour ${busiest}, least gap ${least / 1000} s, beside another ${beside}; barred after the lift by a slow answer ${active}\nwrong ${wrong.length}\n${wrong.slice(0, 6).join("\n")}`);
  expect(wrong).toEqual([]);
};
