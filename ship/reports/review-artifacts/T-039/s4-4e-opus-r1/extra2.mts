// S4.4b review r1x: Ctrl-C after the wait ended; a run note without an owner; the address form that Node itself prints.
import { readFileSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { byHand, folder, has, left, reap, sleep, stopAndShow, tool, until, up, upId, world, NEW, lines } from "./lib.mjs";

{ // y1: --stop waits for a running start; the wait ends; Ctrl-C comes while docker stops
  const w = world("y1"); const f = folder(w);
  const r = tool(w, f, "run", { FAKE_COMPOSE_DELAY: "3" }); await until(has(w.docker, "at-compose")); process.kill(r.child.pid!, "SIGKILL"); await r.exited;
  const s = tool(w, f, "stop", { FAKE_STOP_DELAY: "2" }); await until(has(w.docker, "at-stop")); await sleep(300); process.kill(-s.child.pid!, "SIGINT"); await s.exited;
  console.log(`y1 Ctrl-C after the wait:\n${lines(s.out())}\n   ${left(w, f)}`);
}
{ // y2: an unfinished note of an older version has livekitStarted but no livekitOwner; a foreign LiveKit runs
  const w = world("y2"); const f = folder(w); const b = folder(w, "B");
  const r = tool(w, f, "run"); await until(() => r.out().includes("Step 7")); process.kill(r.child.pid!, "SIGKILL"); await r.exited; reap(f);
  const np = join(f, "data/phone-call-test.json"); const { livekitOwner: _gone, ...old } = JSON.parse(readFileSync(np, "utf8")) as Record<string, unknown>; writeFileSync(np, JSON.stringify(old));
  if (existsSync(join(w.docker, "up"))) unlinkSync(join(w.docker, "up"));
  const h = byHand(w, b, ["start"]); await h.exited; console.log(`y2 by hand in B: up ${upId(w)}; note without owner in A`);
  await stopAndShow(w, f); console.log(`   LiveKit of B still up: ${up(w)}`);
}
{ // y3: what Node prints for a full IPv6 address (listen on an address that this computer does not have; nothing is sent)
  const { filterLogLine } = await import(join(NEW, "phone-test-filter.ts"));
  const message = await new Promise<string>((done) => { const s = createServer(); s.once("error", (e) => done(String(e))); s.listen(8081, "2001:db8:1:2:1c2d:3eff:fe4a:5b6c"); });
  console.log(`y3 Node prints:     ${message}\n   in the Metro file: ${filterLogLine(message, [])}`);
}
process.exit(0);
