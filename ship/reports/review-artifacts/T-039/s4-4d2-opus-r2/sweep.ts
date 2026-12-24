/** Ctrl-C at many moments, in healthy and sick worlds: does it come back, how fast, what is begun after it, what is left? */
import { rig, type PhoneWorld, type Written } from "./rig.js";

const log: Written[] = Array.from({ length: 60 }, (_, i) => ({ at: 700 + i * 900, line: { v: 1, n: i + 1, t: 1_200 + i * 900, k: "phase", p: "ready", c: null, why: null } }));
type Setup = { phone: Partial<PhoneWorld>; db?: Partial<{ openTakes: number; queryTakes: number; endTakes: number }> };
const worlds: Record<string, Setup> = {
  healthy: { phone: { log } },
  "slow phone (every command 2 s)": { phone: { log, adb: () => 2_000 } },
  "very slow clock (4.9 s an answer)": { phone: { log, adb: (w) => (w.includes("date") ? 4_900 : undefined) } },
  "everything hangs from 8 s": { phone: { log, adb: (_w, at) => (at > 8_000 ? 5_000 : undefined) } },
  "cable out 6 to 14 s": { phone: { log, adb: (_w, at) => (at > 6_000 && at < 14_000 ? "no" : undefined), reader: (at) => (at > 6_000 && at < 14_000 ? "ends" : "usual") } },
  "reader ends at once": { phone: { log, reader: () => "ends" } },
  "pm never answers": { phone: { log, adb: (w) => (w.includes("pm list") ? 5_000 : undefined) } },
  "date never answers": { phone: { log, adb: (w) => (w.includes("date") ? "no" : undefined) } },
  "database slow": { phone: { log }, db: { openTakes: 2_400, queryTakes: 2_400, endTakes: 1_500 } },
  "database never closes": { phone: { log }, db: { endTakes: 1e9 } },
};
for (const [name, { phone, db = {} }] of Object.entries(worlds)) {
  let slowest = { took: -1, ms: 0 };
  const odd = new Set<string>();
  for (let ms = 0; ms <= 24_000; ms += 173) {
    const r = rig([phone, { log }]);
    Object.assign(r.run.db, db);
    const { record, took, after } = await r.record(ms);
    if (took > slowest.took) slowest = { took, ms };
    if (!record) { odd.add("did not come back"); continue; }
    if (record.end !== "ended by hand") odd.add(`end: ${record.end}`);
    const others = after.filter((c) => c.words !== "shell date +%s.%N");
    if (others.length) odd.add(`begun after Ctrl-C: ${others[0]!.words}`);
    if (r.run.follows) odd.add("a reader is left");
    if (r.run.most > 2) odd.add("two readers of one phone at once");
    if (r.run.db.open && db.endTakes !== 1e9) odd.add("a database client is left");
    if (r.run.open) odd.add("an adb command is still out (waited for by the command)");
    const last = record.phones[0].log.readers.at(-1);
    if (last && last.end === "still reading") odd.add("a reader 'still reading' in the finished record");
    for (const p of record.phones) for (const l of p.lines) {
      const truth = 0.7 + (l.line.n - 1) * 0.9;
      if (l.at && (l.at.from > truth || l.at.to < truth)) odd.add("a wrong time");
      if (l.at && l.at.to - l.at.from > 0.5) odd.add("a time wider than 0.5 s");
    }
  }
  console.log(`${name}: slowest way back ${Math.round(slowest.took)} ms (pressed at ${slowest.ms}); ${[...odd].join("; ") || "nothing odd"}`);
}

console.log("\nWhat the person hears when no reader can start:");
for (const what of ["pm never answers", "date never answers"]) {
  const r = rig([worlds[what]!.phone, { log }]);
  const { record } = await r.record(60_000);
  console.log(` ${what}: ${JSON.stringify(r.run.said.filter(([, l]) => l.startsWith("Phone 1")))}\n   record: ${JSON.stringify(record.phones[0].log)}`);
}
console.log("\nA reader that goes deaf at 10 s against an app that goes silent at 10 s:");
const deaf = rig([{ log, reader: (at) => (at > 10_000 ? "deaf" : "usual") }, { log }]);
const mute = rig([{ log: log.filter((l) => l.at <= 10_000) }, { log }]);
const [a, b] = [(await deaf.record(60_000)).record, (await mute.record(60_000)).record];
console.log(` same file: ${JSON.stringify(a) === JSON.stringify(b)}; said to the person: ${JSON.stringify(deaf.run.said.filter(([, l]) => l.startsWith("Phone 1")))}`);
