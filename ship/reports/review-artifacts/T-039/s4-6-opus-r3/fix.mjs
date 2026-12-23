// A possible repair, only in copies here: at a hold, and when the settings change, a booking gets its time from its bytes
// and the rate that is valid now. Then the same cases and random schedules run against it.
import { readFileSync, writeFileSync } from "node:fs";
const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/s4-6-opus-r3/";
let text = readFileSync(`${here}sim-head.mts`, "utf8");
const swap = (a, b) => { const next = text.replace(a, () => b); if (next === text) throw new Error(a); text = next; };
swap("function rebook(link: Link, holdUntil: number): void {", "function rebook(link: Link, holdUntil: number, rate: number | null): void {");
swap("+ turn.ms;\n    turn.endsAt", "+ (rate === null ? 0 : (turn.bytes / rate) * 1000);\n    turn.endsAt");
swap("rebook(link, shared.holdUntil);", "rebook(link, shared.holdUntil, shared.settings.bytesPerSecondPerDirection);");
swap("shared.settings = checked({ ...shared.settings, ...next });", `shared.settings = checked({ ...shared.settings, ...next });
      if (performance.now() < shared.holdUntil) {
        for (const link of shared.links) rebook(link, shared.holdUntil, shared.settings.bytesPerSecondPerDirection);
      }`);
writeFileSync(`${here}sim-fix.mts`, text);
for (const name of ["cases", "random"]) {
  const source = readFileSync(`${here}${name}.mts`, "utf8");
  writeFileSync(`${here}${name}-fix.mts`, source.replace("./sim-head.mts", "./sim-fix.mts"));
}
