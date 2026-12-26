// Review only: node data/app-last-p/setup.mjs (from the root). Takes the saved probes over; they lie one folder deeper here.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FROM = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts";
const HERE = "data/app-last-p";
for (const [source, name] of [["T-055/opus-r2", "bio-r2"], ["T-054/opus-r1", "look-r1"], ["T-048/astra-a11", "astra-a11"]]) {
  mkdirSync(join(HERE, name), { recursive: true });
  for (const file of readdirSync(join(FROM, source), { withFileTypes: true })) {
    if (!file.isFile() || !/\.(ts|js|mjs|md)$/.test(file.name)) continue;
    const text = readFileSync(join(FROM, source, file.name), "utf8");
    writeFileSync(join(HERE, name, file.name), text.replaceAll("../../projects/", "../../../projects/"));
  }
}
