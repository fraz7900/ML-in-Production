/** Phone 1 sends nothing in its last reading before the tap, and what it RECEIVED is not known there. Both heads. */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { showRecord as oldShow } from "./old/scripts/phone-show.js";
import { showRecord as newShow } from "../../projects/yaarian/scripts/phone-show.js";
import { readings } from "../../projects/yaarian/scripts/phone-world.js";
import { recordOf, run } from "./records.js";

const make = (seed: number) => recordOf(run(seed, ({ phones: [one] }) => {
  const own = readings(one).filter((l) => l.t < 345_000);
  const [held, last] = own.slice(-2);
  Object.assign(last!, { bytesUp: held!.bytesUp, bytesDown: null, energy: null, down: null });
}));
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), "out", "q-sending-stands-received-not-known.json"), make(1));
for (const [head, show] of [["d2abdbac", oldShow], ["7fe603b4", newShow]] as const) {
  let clean = 0;
  for (let seed = 1; seed <= 40; seed++) if (!show(make(seed)).some((l) => /^\s*!!/.test(l))) clean += 1;
  const lines = show(make(1));
  console.log(`${head}: ${clean} of 40 without any "!!";${lines.at(-1)}`);
  for (const l of lines) if (/^\s*!!|last readings before the End/.test(l)) console.log(`   ${l.trim()}`);
}
