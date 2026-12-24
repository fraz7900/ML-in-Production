// node data/s4-4i-opus-r1/sweep.mjs   905, 911, 1321 and the last line of the screen, at EVERY wait of a run.
import { rig, run, START, rename, show } from "./lib.mjs";
const BEGIN = /^(CREATE|spawn backend|metro start|livekit start)|--no-rebind| install |am start/;
const END = /^(Everything|Not everything|Nothing was started|Could not update)/;

for (const installed of [true, false]) {
  const plain = rig({ installed });
  const code = await run(START, plain.deps);
  const waits = plain.ops.length;
  show(`app ${installed ? "installed" : "missing"}: plain run`, { code, waits, left: plain.left(), last: plain.lines.at(-1) });
  if (installed) show("order of the waits", plain.ops.join("\n"));
  for (const event of ["Ctrl-C", "note unwritable from now on"]) {
    const begun = new Set(), left = [], lies = [], stops = [], ends = {};
    for (let i = 1; i <= waits; i++) {
      const r = rig({ installed });
      let cut = Infinity, where = "";
      r.at = (what, k) => {
        if (k !== i) return undefined;
        cut = r.ops.length; where = what;
        if (event === "Ctrl-C") r.interrupt(); else rename.fail = (to) => to === r.path;
        return undefined;
      };
      await run(START, r.deps);
      for (const op of r.ops.slice(cut)) if (BEGIN.test(op)) begun.add(`${where} -> ${op}`);
      if (r.left().length) left.push(`${where}: ${r.left()}`);
      const last = r.lines.at(-1);
      const kind = END.exec(last)?.[1] ?? `other: ${last}`;
      ends[kind] = (ends[kind] ?? 0) + 1;
      if (/^(Everything|Nothing)/.test(last) && r.left().length) lies.push(`${where}: ${last} / ${r.left()}`);
      rename.fail = () => false;
      r.at = () => undefined;
      const from = r.ops.length;
      const again = await r.stop();
      const acts = r.ops.slice(from).filter((o) => /force-stop|--remove/.test(o));
      if (again !== 0 || acts.length || r.left().length) stops.push(`${where}: --stop ${again}, acts ${acts.length}, left ${r.left()}`);
    }
    show(`${event} at each of ${waits} waits`, { begun: [...begun], left, lies, "last lines": ends, "--stop afterwards, not plain": stops });
  }
}
process.exit(0);
