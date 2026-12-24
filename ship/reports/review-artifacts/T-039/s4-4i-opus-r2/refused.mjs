// node data/s4-4i-opus-r1/refused.mjs   1341 further: the port was refused AND the run leaves something, so its note stays open. --stop must leave the other program's port.
import { rig, run, START, bad, show } from "./lib.mjs";
const r = rig(); let down = true;
r.at = (w) => {
  if (w.startsWith("-s FAKE_ONE reverse --no-rebind tcp:3000")) { r.world.ports.set("FAKE_ONE tcp:8081", "tcp:8081"); r.world.foreign.add("FAKE_ONE tcp:8081"); }
  return w === "livekit stop" && down ? bad("ERROR: Could not list running containers for x") : undefined;
};
const code = await run(START, r.deps);
const noted = r.note().phones; down = false;
show("refused, then a leftover", { code, noted, stop: await r.stop(), "8081 of the other program": r.world.ports.get("FAKE_ONE tcp:8081") ?? "gone", left: r.left() });
process.exit(0);
