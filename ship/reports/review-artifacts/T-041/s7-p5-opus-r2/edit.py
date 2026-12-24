import pathlib
p = pathlib.Path("driver.mts"); t = p.read_text()
def r(a, b):
    global t
    assert t.count(a) == 1, (t.count(a), a[:60]); t = t.replace(a, b)
r('// Usage: tsx driver.mts <runs> <refusedWhileFree 0|1> [seed]\nimport * as machine from "../../projects/yaarian/apps/mobile/src/practice/answerMachine";\n',
'''// Round 2: adapted to the changed names (readAfter, joinOver, net). Modes: 0 and 1 as in round 1 (1: a join of an ended call is
// refused and nothing else is said); 2: the controller of 7abd6c25 with its two words, a 20 s limit, stubborn refusals, lost words.
// Usage: tsx driver.mts <first seed> <runs> <mode 0|1|2> [log]    MACHINE=<folder> takes a changed copy.
const machine = await import(process.env.MACHINE ? `./faults/${process.env.MACHINE}/answerMachine` : "../../projects/yaarian/apps/mobile/src/practice/answerMachine");
''')
r('type Call = { id: string; req: string; state: "accepted" | "ended"; joined: boolean; at: number };',
  'type Call = { id: string; req: string; state: "accepted" | "ended"; joined: boolean; at: number; stubborn?: boolean; out?: boolean; over?: boolean };')
r('function run(seed: number, refusedWhileFree: boolean) {', 'function run(seed: number, mode: number) {\n  const refusedWhileFree = mode >= 1, calm = mode === 2 && seed % 3 === 0;')
r('other: 0 };\n', 'other: 0, over: 0, refused: 0, net: 0, maxJoins: 0, longest: 0 };\n')
r('case "readOne":\n        send("readOne", r.id, () => ({ request: view(r) }), (a) => feed(a.failure ? { type: "failed", of: "read", requestId: r.id, failure: a.failure, now } : { type: "read", request: a.request, now }));',
  'case "readOne":\n      case "readAfter": { const name = e.type === "readOne" ? "read" : "readAfter";\n        send(e.type, r.id, () => ({ request: view(r) }), (a) => feed(a.failure ? { type: "failed", of: name, requestId: r.id, failure: a.failure, now } : { type: name, request: a.request, now }));')
r('''        return;
      case "readCall":''', '''        return; }
      case "readCall":''')
r('        endTimes.set(c.id, (endTimes', '        if (c.over) problem("end after over");\n        c.out = false; // P6 takes back the slot\n        endTimes.set(c.id, (endTimes')
r('if (joinTries.get(c.id)! > 20) { problem("more than twenty joins of one call"); return; }',
  'facts.maxJoins = Math.max(facts.maxJoins, joinTries.get(c.id)!);\n        if (c.out) problem("a second join while one is out");')
r('const refuse = slot !== "free" || (refusedWhileFree && c.state === "ended");',
  'c.stubborn ??= mode === 2 && chance(calm ? 0.4 : 0.15);\n        const refuse = slot !== "free" || c.stubborn || (refusedWhileFree && c.state === "ended");')
r('          if (refuse) {\n', '          if (refuse) {\n            facts.refused++;\n            if (mode === 2 && c.state === "ended") { c.over = true; facts.over++; feed({ type: "joinOver", requestId: r.id, now }); }\n')
r('          if (joinedCalls.has(c.id)) problem("joined twice");\n          joinedCalls.add(c.id); c.joined = true; facts.joined++;\n          feed({ type: "joined", requestId: r.id, now });',
'''          const connect = () => { if (joinedCalls.has(c.id)) problem("joined twice"); c.out = false;
            joinedCalls.add(c.id); c.joined = true; facts.joined++; feed({ type: "joined", requestId: r.id, now }); };
          if (mode < 2) return connect();
          c.out = true;
          const over = () => { if (!c.out) return; c.out = false; c.over = true; facts.over++; c.state = "ended"; feed({ type: "joinOver", requestId: r.id, now }); };
          const p = rand();
          if (p < 0.1) return; // neither word comes
          const ready = chance(0.2) ? between(3000, 25_000) : between(10, 3000);
          for (let t = 500; t < 20_000; t += 500) at(t, () => { if (c.state === "ended") over(); }); // an event or a read
          at(20_000, over);
          at(ready, () => { if (!c.out) return; if (p < 0.3 || c.state === "ended") return over(); connect(); });''')
r('feed({ type: "timer", timer: e.timer, requestId: e.requestId, now }); });',
  'if (e.timer === "net" && state.yes.answering?.requestId === e.requestId && state.yes.answering.joinSent && state.yes.answering.step === "joining") facts.net++;\n          feed({ type: "timer", timer: e.timer, requestId: e.requestId, now }); });')
r('      if (took > 20_050) problem("connecting for more than 20 s");',
  '      facts.longest = Math.max(facts.longest, took);\n      if (took > (was.joinSent ? (mode === 2 ? 45_050 : 20_050) : 20_050)) problem("connecting for too long");')
r('l.step === "readRequest" ? "readOne"', 'l.step === "readRequest" ? "readAfter"')
r('    const drawn = card(state);\n    if (drawn &&', '    if (a?.step === "joining" && !busy(a.requestId, [], [a.joinSent ? "net" : "slot"]) && input.type !== "timer") problem("joining without a clock");\n    const drawn = card(state);\n    if (drawn &&')
r('    const c = card(state), a = state.yes.answering;\n    if (p', '    const c = card(state), a = state.yes.answering;\n    if (calm && a && a.step !== "said") return;\n    if (p')
r('if (a && a.step !== "said" && !(a.step === "joining" && !a.joinSent && timers.size)) problem', 'if (a && a.step !== "said") problem')
i = t.index('const [runs = "2000"')
t = t[:i] + '''const [first = "1", runs = "2000", mode = "0", show] = process.argv.slice(2);
const seen = new Map<string, { n: number; seed: number; length: number }>();
const total: Record<string, number> = {};
for (let seed = Number(first); seed < Number(first) + Number(runs); seed++) {
  const { bad, log, facts } = run(seed, Number(mode));
  for (const [k, v] of Object.entries(facts)) total[k] = ["maxJoins", "longest"].includes(k) ? Math.max(total[k] ?? 0, v) : (total[k] ?? 0) + v;
  for (const b of bad) { const e = seen.get(b); if (!e || log.length < e.length) seen.set(b, { n: (e?.n ?? 0) + 1, seed, length: log.length }); else e.n++; }
  if (show) console.log(log.join("\\n"));
}
console.log(JSON.stringify({ first, runs, mode, total }), "\\n", [...seen].map(([k, v]) => `${v.n} x ${k} (shortest seed ${v.seed})`).join("\\n "));
'''
p.write_text(t)
