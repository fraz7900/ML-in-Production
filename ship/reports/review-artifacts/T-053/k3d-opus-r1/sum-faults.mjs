// node sum-faults.mjs <log> <fault set>: which planted faults loaded, and which turned a test red.
import { readFileSync } from "node:fs";

const { FAULTS } = await import(`./${process.argv[3]}.mjs`);
const log = readFileSync(new URL(process.argv[2], import.meta.url), "utf8").replace(/\u001b\[[0-9;]*m/g, "");
for (const name of Object.keys(FAULTS)) {
  const loaded = new RegExp(`APPLIED ${name} `).test(log);
  const red = [...log.matchAll(new RegExp(`FAIL\\s+\\|fault-${name}\\| (.*)`, "g"))].map((match) => match[1].slice(0, 130));
  console.log(`${loaded ? "loaded" : "NOT LOADED"} ${red.length ? "red  " : "GREEN"} ${name} ${red[0] ?? ""}`);
}
