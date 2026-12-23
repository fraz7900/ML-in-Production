// Builds sim3.test.ts from the round 2 simulation: adds first arrivals, outages, and "were together within 30 s".
import { readFileSync, writeFileSync } from "node:fs";

const folder = import.meta.dirname;
let text = readFileSync(`${folder}/sim.test.ts`, "utf8");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not once: ${from}`);
  text = text.replace(from, () => to);
};
swap("fewSince: number;\n}", "fewSince: number;\n  first: Map<string, number>; lastTogether: number; lastPair: number;\n}");
swap("churn: number; talk: number }", "churn: number; talk: number; outages: number }");
swap("marksWhileAsking: 0 };", "marksWhileAsking: 0,\n  tooSoon: 0, soonest: Infinity, returns: 0, returnsLongest: 0, returnsLongestQuiet: 0, noCall: 0, unansweredLooks: 0 };");
swap("looks: [], queue: [], fewSince: now };", "looks: [], queue: [], fewSince: now, first: new Map(), lastTogether: -Infinity, lastPair: 0 };");
// First arrival as the server learns it: an allowed join, or a list.
swap("for (const [, session] of sessions) session.known = true;",
  "for (const [identity, session] of sessions) { session.known = true; if (!call.first.has(identity)) call.first.set(identity, now); }");
swap("occupancy.arrived(call.id, identity);",
  "occupancy.arrived(call.id, identity);\n      if (!call.first.has(identity)) call.first.set(identity, now);");
// Two known people together, and for how long, when one of them leaves.
swap("    call.present.delete(identity);\n    crowd(call);", `    const pair = [...call.present.values()];
    if (pair.length >= 2 && pair.every((one) => one.known)) {
      call.lastTogether = now;
      call.lastPair = now - Math.max(...pair.map((one) => one.arrived));
    }
    call.present.delete(identity);
    crowd(call);`);
swap("    if (here.length < 2) waits.push(now - call.fewSince);", `    for (const [identity, arrivedAt] of call.first) {
      totals.soonest = Math.min(totals.soonest, last.asked - arrivedAt);
      if (last.asked - arrivedAt < 29_750) {
        totals.tooSoon += 1;
        problems.push(\`seed \${seed}: \${call.id} ended at \${now.toFixed(0)}, \${identity} first came at \${arrivedAt.toFixed(0)}\`);
      }
    }
    // Not a problem by the design (843), but how long can a return be that saves nothing?
    if (here.length < 2 && now - call.lastTogether < 29_750) {
      totals.returns += 1;
      totals.returnsLongest = Math.max(totals.returnsLongest, call.lastPair);
      if (settings.errors === 0 && settings.outages === 0) totals.returnsLongestQuiet = Math.max(totals.returnsLongestQuiet, call.lastPair);
    }
    if (here.length < 2) waits.push(now - call.fewSince);`);
// Outages of LiveKit's lists, for everybody, 2 to 9.5 s.
swap("  const answer = async <T>(read: () => T): Promise<T> => {",
  `  let downUntil = 0;
  const outages = async (): Promise<void> => {
    while (!over) { await sleep(between(500, 20_000)); downUntil = now + between(2_000, 9_500); await sleep(downUntil - now); }
  };
  if (settings.outages > 0) void outages();
  const answer = async <T>(read: () => T): Promise<T> => {
    if (now < downUntil && chance(settings.outages)) { totals.unansweredLooks += 1; await sleep(between(1, 300)); throw new Error("LiveKit"); }`);
swap("churn: 0.7, talk: 0.05,\n    });", "churn: 0.7, talk: 0.05,\n      outages: [0, 0.7, 1][Math.floor(random() * 3)]!,\n    });");
swap("churn: 0, talk: 0 }, true)", "churn: 0, talk: 0, outages: 0 }, true)");
swap("expect({ strong: totals.strong, early: totals.early, secondEnd: totals.secondEnd }).toEqual({ strong: 0, early: 0, secondEnd: 0 });",
  "expect({ strong: totals.strong, early: totals.early, secondEnd: totals.secondEnd, tooSoon: totals.tooSoon })\n    .toEqual({ strong: 0, early: 0, secondEnd: 0, tooSoon: 0 });");
// The other way round: how long after the last thing that may start the wait again does a lone call still live?
swap("noCall: 0,", "longestClean: 0, longestCleanWhere: \"\", openClean: 0,");
swap("fewSince: now, first:", "fewSince: now, moved: now, first:");
swap("first: Map<string, number>; lastTogether", "moved: number; first: Map<string, number>; lastTogether");
// The design counts first arrivals anew in each new room and after a restart: `fresh` is the last such arrival.
swap("moved: number; first: Map<string, number>;", "moved: number; fresh: number; met: Set<string>; first: Map<string, number>;");
swap("moved: now, first: new Map(),", "moved: now, fresh: 0, met: new Set(), first: new Map(),");
swap("      occupancy.arrived(call.id, identity);", "      occupancy.arrived(call.id, identity);\n      meets(call, identity);");
swap("{ session.known = true; if", "{ session.known = true; meets(call, identity); if");
const later = () => swap("  const isClean =", `  const meets = (call: SimCall, identity: string) => {
    const key = \`\${epoch} \${call.sid} \${identity}\`;
    if (!call.met.has(key)) { call.met.add(key); call.fresh = now; }
  };
  const isClean =`);
swap("  let epoch = 0;","  let epoch = 0;\n  let epochAt = 0;");
swap("      epoch += 1;", "      epoch += 1;\n      epochAt = now;");
swap("call.present.clear(); crowd(call);", "call.present.clear(); crowd(call); call.moved = now;");
swap("  over = true;\n  events = [];", `  over = true;
  for (const call of calls.values()) if (call.state === "accepted") clean(call, true);
  events = [];`);
swap("  // ---- What the loop's end is measured against.", `  const isClean = settings.errors === 0 && settings.outages === 0 && settings.slow === 0 && settings.holds === 0;
  const clean = (call: SimCall, open: boolean) => {
    if (!isClean || call.present.size >= 2) return;
    const waited = now - Math.max(call.fewSince, call.moved, epochAt, ...call.first.values());
    if (waited > totals.longestClean) {
      totals.longestClean = waited;
      totals.longestCleanWhere = \`seed \${seed} \${call.id}\${open ? " still open" : ""} at \${now.toFixed(0)}\`;
    }
    if (open && waited > 37_000) totals.openClean += 1;
  };
  // ---- What the loop's end is measured against.`);
swap("...call.first.values());", "call.fresh);");
later();
swap("    totals.ends += 1;", "    totals.ends += 1;\n    clean(call, false);");
writeFileSync(`${folder}/sim3.test.ts`, text);
