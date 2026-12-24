import {rig,run,START,BEGIN,dir} from './rig.mjs';import {existsSync} from 'node:fs';
const cleaning = (what) => /^(DROP|drop|metro stop|livekit stop)|--remove/.test(what);

for (const installed of [true, false]) {
  const plain = rig(installed);
  const code = await run(START, plain.deps);
  const n = plain.ops.length;
  const lastSetup = plain.ops.indexOf("measure") + 1;
  console.log(`\n=== app ${installed ? "installed" : "missing"}: plain run ends ${code}, ${n} waits, ${plain.writes} note accesses; clean: ${plain.ports.size === 0 && !plain.world.db}`);
  if (lastSetup === 0) { console.log(plain.lines.join("\n")); process.exit(1); }

  for (const event of ["Ctrl-C", "note stays unwritable"]) {
    const begunAfter = [], left = [], unsaid = [], codes = new Set();
    for (let i = 1; i <= lastSetup; i++) {
      const r = rig(installed);
      let cut = -1;
      r.at = (_w, k) => { if (k === i) { cut = r.ops.length; event === "Ctrl-C" ? r.interrupt() : r.breakNote(); } };
      codes.add(await run(START, r.deps));
      for (const op of r.ops.slice(cut)) if (BEGIN.test(op)) begunAfter.push(`${r.ops[i - 1]}  ->  ${op}`);
      if (r.ports.size || r.world.db || r.world.backend || r.world.metro || r.world.lk) left.push(r.ops[i - 1]);
      const stopsWithoutAct = r.ops.filter((o) => o.includes("force-stop")).length > 0 && !r.ops.some((o) => / install |am start/.test(o)) && !r.ops.slice(0, i).some((o) => o.includes("force-stop"));
      if (stopsWithoutAct) unsaid.push(`force-stop without an act: ${r.ops[i - 1]}`);
      r.mendNote(); r.at = () => {};
      const again = await run({ mode: "stop" }, { ...Object.fromEntries(Object.entries(r.deps)), notePath: r.path, readProcessStartTime: () => null });
      if (again !== 0) unsaid.push(`--stop afterwards ${again}: ${r.ops[i - 1]}`);
    }
    console.log(`${event} at each of ${lastSetup} waits; exit codes ${[...codes]}\n  begun after it: ${JSON.stringify([...new Set(begunAfter)], null, 1)}\n  left behind: ${JSON.stringify(left)}\n  other: ${JSON.stringify([...new Set(unsaid)])}`);
  }

  { // A crash at every wait: is everything that exists in the note on disk?
    const r = rig(installed), gaps = [];
    r.live = true;
    r.at = (w) => { if (w === "measure") r.live = false; if (r.live) for (const u of r.unsaid()) gaps.push(`${w}: ${u}`); };
    await run(START, r.deps);
    console.log(`crash at each wait, not in the note: ${JSON.stringify(gaps)}`);
  }

  { // Exactly the k-th note access fails; then the ordinary end and, if the note is open, --stop.
    const odd = [];
    for (let k = 2; k <= plain.writes; k++) {
      const r = rig(installed), gaps = [];
      r.failWrite = k; r.live = true;
      r.at = (w) => { if (w === "measure" || cleaning(w)) r.live = false; if (r.live) for (const u of r.unsaid()) gaps.push(`${w}: ${u}`); };
      const c = await run(START, r.deps);
      const open = r.disk().stopped !== true;
      const before = r.ops.length;
      if (gaps.length) odd.push(`write ${k}: exists but not noted: ${[...new Set(gaps)].slice(0, 2).join(" | ")}`);
      if (r.ports.size || r.world.db) odd.push(`write ${k}: left`);
      if (open) {
        const s = await run({ mode: "stop" }, { ...Object.fromEntries(Object.entries(r.deps)), notePath: r.path, readProcessStartTime: () => null });
        const touched = r.ops.slice(before).filter((o) => /force-stop|--remove/.test(o));
        if (s !== 0 || touched.length) odd.push(`write ${k}: run ${c}, --stop ${s}, touched ${touched}`);
      }
    }
    console.log(`one failed write at each of ${plain.writes} accesses: ${JSON.stringify(odd, null, 1)}`);
  }
}
console.log(existsSync(dir) ? "\nend" : "");
process.exit(0);

