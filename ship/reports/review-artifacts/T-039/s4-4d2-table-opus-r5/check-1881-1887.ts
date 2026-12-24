/** Round 4: the records that showed 1881 to 1886 in round 3, played again. From projects/yaarian, as mine.ts. */
import { readFileSync } from "node:fs";

import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";

const AT = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/s4-4d2-table-opus-r3/";
const FILES = [
  "A-good", "B-good-first-ring-not-answered", "D-good-other-says-lost-after-End", "E-microphone-by-itself-18s-after-End", "L-microphone-on-before-the-first-call",
  "P-microphone-on-again-after-Block", "U-server-ended-the-long-call-27s-before-End", "V-server-ended-the-second-call-18s-before-Block",
  "W-both-connections-dead-9s-before-End-then-remote", "X-no-reading-of-phone-2-for-10s-then-remote", "I-accepted-call-lost-before-the-long-one",
  "AA-lost-call-first-and-the-server-never-ended-the-long-one", "O-good-android-11", "N-android-11-next-call-7s-after-End", "M-no-clock-for-70s-and-microphone-off",
  "H-server-learns-of-End-and-Block-late", "R-both-ends-open-until-4.9s",
];
for (const name of FILES) {
  const lines = showRecord(readFileSync(`${AT}${name}.json`, "utf8"));
  console.log(`##### ${name}: ${lines.at(-1)?.trim()}`);
  for (const line of lines) if (/^\s*!!|outside calls|never "connected"/.test(line)) console.log(line.slice(0, 220));
}
