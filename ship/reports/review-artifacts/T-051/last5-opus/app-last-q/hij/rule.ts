// Review only: the one rule without its exception. Counts for an hour, and random orders with connections of every length.
import { phone, dice, MIN, type Server } from "./phone";


export const hours = async (part: number, of: number) => {
  const rows: string[] = [];
  const kinds: [string, (w: Server) => void, boolean?][] = [
    ["good", () => undefined],
    ["events refused", (w) => { w.events = "refused"; }],
    ["no network", (w) => { w.net = "down"; }],
    ["events refused, answers after 9.9 s", (w) => { w.events = "refused"; w.slow = () => 9_900; }],
    ["events refused, answers after 11 s", (w) => { w.events = "refused"; w.slow = () => 11_000; }],
    ["events refused, renewals refused and due", (w) => { w.events = "refused"; w.renewWord = "refused"; }, true],
    ["accepted and closed at once", (w) => { w.lives = () => 0; }],
    ["cut after 1 s", (w) => { w.lives = () => 1_000; }],
    ["cut after 8 s", (w) => { w.lives = () => 8_000; }],
    ["cut after 9.5 s", (w) => { w.lives = () => 9_500; }],
    ["cut after 11 s", (w) => { w.lives = () => 11_000; }],
    ["cut after 60 s", (w) => { w.lives = () => 60_000; }],
  ];
  for (const [name, set, renewDue] of kinds.filter((_, n) => n % of === part)) {
    const roll = dice(name.length * 97);
    const luck = dice(name.length * 31 + 5);
    jest.spyOn(Math, "random").mockImplementation(luck);
    const t = await phone(roll, { renewDue: renewDue === true });
    await t.run(15_000);
    set(t.w);
    if (t.w.lives() !== Infinity) t.mySockets().forEach((one) => { if (one.open) t.close(one); });
    const [q, r, c, o] = [t.asked.length, t.all.length, t.tries.length, t.openings.length];
    let off = 0; let gap = 0; let longest = 0;
    await t.run(60 * MIN, () => { if (t.online()) gap = 0; else { off += 500; gap += 500; longest = Math.max(longest, gap); } });
    const mine = t.asked.slice(q);
    const gaps = mine.slice(1).map(({ at }, n) => at - mine[n]!.at);
    rows.push(`${name}: ${mine.length} status (${mine.filter(({ others }) => others > 0).length} beside another), least gap ${gaps.length === 0 ? "-" : Math.min(...gaps) / 1000} s; ${t.tries.length - c} connections, ${t.openings.length - o} opened, ${t.all.length - r} requests; without events ${Math.round((off / (60 * MIN)) * 100)} %, longest ${longest / 1000} s; barred ${t.barred()}`);
    t.s.render(null);
  }
  console.log(rows.join("\n"));
};

export const random = async (first: number, rounds: number) => {
  const late: string[] = []; const old: string[] = []; const wrong: string[] = []; const beside: Record<string, number> = {};
  let worst = 0; let learned = 0; let questions = 0; let busiest = 0; let busiestTries = 0; let back = 0; let backStory = "";
  for (let seed = first; seed < first + rounds; seed += 1) {
    const roll = dice(seed * 7307 + 11);
    jest.spyOn(Math, "random").mockImplementation(dice(seed * 911 + 3));
    const t = await phone(roll, { renewDue: roll() < 0.4 });
    const story: string[] = [];
    let awake = 0; let without = 0; let was = false;
    const watch = () => {
      const now = t.barred(); const last = t.asked.filter((one) => one.done !== null && one.suspended).at(-1);
      if (now && !was && !t.w.suspended && last !== undefined && t.openings.some((at) => at > last.at)) old.push(`seed ${seed}: ${story.slice(-5).join(" > ")}`);
      was = now;
      // A half dead connection hides the closing: then the bound is the phone's own, so it is left out here and counted apart.
      const good = t.w.net === "up" && t.w.lose === 0 && !t.w.halfDead;
      if (t.w.suspended && good && !t.barred()) { awake += 500; if (awake > worst) worst = awake; if (awake > 7 * MIN + 18_000) { late.push(`seed ${seed}: ${story.slice(-9).join(" > ")}`); awake = Number.NEGATIVE_INFINITY; } }
      else { if (t.barred() && awake > 0) learned += 1; awake = 0; }
      if (!t.w.suspended && good && t.w.events === "up" && t.w.lives() === Infinity && !t.barred() && !t.online()) { without += 500; if (without > back) { back = without; backStory = `seed ${seed}: ${story.slice(-6).join(" > ")}`; } } else without = 0;
    };
    for (let n = 0; n < 16; n += 1) {
      const pick = roll();
      if (pick < 0.15) { t.w.suspended = true; story.push("suspended"); }
      else if (pick < 0.28) { t.w.suspended = false; story.push("lifted"); }
      else if (pick < 0.36) { t.w.net = t.w.net === "up" ? "down" : "up"; story.push(`net ${t.w.net}`); }
      else if (pick < 0.42) { t.mySockets().forEach((one) => { if (one.open && !one.closed) t.close(one); }); story.push("Wi-Fi to mobile"); }
      else if (pick < 0.56) { const lives = [0, 1_000, 3_000, 9_000, 9_500, 11_000, Infinity][Math.floor(roll() * 7)]!; t.w.lives = () => lives; t.w.events = "up"; story.push(`lives ${lives / 1000}`); }
      else if (pick < 0.62) { t.w.events = t.w.events === "up" ? "refused" : "up"; story.push(`events ${t.w.events}`); }
      else if (pick < 0.66) { t.w.halfDead = !t.w.halfDead; story.push(`half dead ${t.w.halfDead}`); }
      else if (pick < 0.73) { const least = [50, 3_000, 9_000, 12_000][Math.floor(roll() * 4)]!; t.w.slow = () => least * (0.5 + roll()); story.push(`slow ${least}`); }
      else if (pick < 0.77) { t.w.lose = t.w.lose === 0 ? 0.5 : 0; story.push(`lose ${t.w.lose}`); }
      else if (pick < 0.82) { t.w.renewWord = (["good", "lost", "refused"] as const)[Math.floor(roll() * 3)]!; story.push(`renew ${t.w.renewWord}`); }
      else if (pick < 0.89) { const ms = [5_000, 50_000, 10 * MIN, 9 * 60 * MIN][Math.floor(roll() * 4)]!; story.push(`sleep ${ms / 1000}`); await t.sleep(ms, roll() < 0.8); }
      else if (pick < 0.95) { story.push("return"); await t.front(); }
      else if (t.barred()) { story.push("check again"); void t.owner.auth.checkAccount(); }
      await t.run([2_000, 7_000, 15_000, 60_000, 4 * MIN][Math.floor(roll() * 5)]!, watch);
    }
    Object.assign(t.w, { net: "up", lose: 0, slow: () => 50, events: "up", lives: () => Infinity, halfDead: false }); story.push("at rest");
    await t.run(8 * MIN, watch);
    if (!t.barred() && t.w.suspended) wrong.push(`seed ${seed}: suspended and not told: ${story.slice(-9).join(" > ")}`);
    if (t.barred() && !t.w.suspended && story.lastIndexOf("lifted") < story.lastIndexOf("suspended")) wrong.push(`seed ${seed}: barred and never suspended`);
    await t.sleep(61_000); await t.run(12_000);
    if (t.barred() !== t.w.suspended) wrong.push(`seed ${seed}: shows ${t.barred()}, is ${t.w.suspended}: ${story.slice(-9).join(" > ")}`);
    if (!t.w.suspended && !t.online()) wrong.push(`seed ${seed}: no connection at rest`);
    for (const one of t.asked) if (one.others > 0) { const key = one.barred ? "while barred" : "NOT barred"; beside[key] = (beside[key] ?? 0) + 1; }
    questions += t.asked.length;
    for (const { at } of t.asked) busiest = Math.max(busiest, t.asked.filter((one) => one.at >= at && one.at < at + 60 * MIN && !one.barred).length);
    for (const at of t.tries) busiestTries = Math.max(busiestTries, t.tries.filter((one) => one >= at && one < at + 60 * MIN).length);
    if (t.s.errors.length > 0) wrong.push(`seed ${seed}: threw ${String(t.s.errors[0])}`);
    t.s.render(null);
  }
  console.log(`rounds ${rounds}; learned ${learned}; longest awake wait ${worst / 1000} s; longest without a connection while all is good ${back / 1000} s (${backStory}); questions ${questions}; busiest hour ${busiest} questions, ${busiestTries} connections; beside another: ${JSON.stringify(beside)}\nbarred by an answer older than the opening: ${old.length}\n${old.join("\n")}\nlate:\n${late.join("\n")}\nwrong:\n${wrong.join("\n")}`);
  expect(wrong).toEqual([]);
  expect(late).toEqual([]);
};
