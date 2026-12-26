// Review only: prints the earlier words of the given finding ids from the saved result files of the main checkout.
import { readdirSync, readFileSync } from "node:fs";
const dir = "/home/fraz79/projects/paseo-trial-repo/data/reviews";
const ids = process.argv.slice(2);
for (const name of readdirSync(dir).filter((one) => /^t0(48|52|54|55)-.*(last|app|a14)/.test(one) && !/ledger/.test(one))) {
  const { findings = [] } = JSON.parse(readFileSync(`${dir}/${name}`, "utf8"));
  for (const one of findings) if (ids.includes(one.id)) console.log(`${name} ${one.id} ${one.severity} ${one.class} ${one.status}: ${one.title}\n   ${String(one.evidence).slice(0, 900)}\n`);
}
