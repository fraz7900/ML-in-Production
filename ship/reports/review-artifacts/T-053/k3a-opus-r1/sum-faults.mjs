// Reads faults.log: which planted faults loaded, and which turned a test red.
import { readFileSync } from "node:fs";

import { FAULTS } from "./faults.mjs";

const log = readFileSync(new URL(process.argv[2] ?? "faults.log", import.meta.url), "utf8").replace(/\u001b\[[0-9;]*m/g, "");
for (const name of Object.keys(FAULTS)) {
  const loaded = new RegExp(`APPLIED ${name} `).test(log);
  const red = [...log.matchAll(new RegExp(`FAIL\\s+\\|fault-${name}\\| (.*)`, "g"))].map((match) => match[1].slice(0, 150));
  console.log(`${loaded ? "loaded" : "NOT LOADED"} ${red.length ? "red  " : "GREEN"} ${name} ${red[0] ?? ""}`);
}
