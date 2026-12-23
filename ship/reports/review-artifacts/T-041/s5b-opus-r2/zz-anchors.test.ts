// Reviewer probe (T-041 S5b, Opus r2): the three changed anchors, each part of the fault alone, and what the rule then says.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const sources = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const FILE = "rooms/routes.ts";
const original = sources.get(FILE)!;
const probe = "await services.media.probe(id).catch(() => undefined)";
const lock = "const { call, accounts, friendship, now } = locked;";
const cases: Record<string, string> = {
  "unchanged": original,
  "test 1 (pre-lock probe removed, probe after the lock)": original.replace(probe, "undefined").replace(lock, `${lock}\n      await services.media.probe(id);`),
  "test 1, only the removal": original.replace(probe, "undefined"),
  "test 2 (second probe after the lock)": original.replace(lock, `${lock}\n      await services.media.probe(id);`),
  "test 3 (other argument and a catch)": original.replace(lock, `${lock}\n      await services.media.probe(call.id).catch(() => undefined);`),
  "probe in the new restart branch": original.replace("if (!locked) return { outdated: true as const };",
    "if (!locked) { await services.media.probe(id); return { outdated: true as const }; }"),
};
it("anchors", () => {
  for (const [name, text] of Object.entries(cases)) {
    const rules = s0Violations(new Map(sources).set(FILE, text)).map(({ rule }) => rule);
    appendFileSync(process.env.PROBE_OUT!, `${name}: changed ${text !== original}; anchor ${original.split(lock).length - 1}x, probe ${original.split(probe).length - 1}x; ${JSON.stringify(rules)}\n`);
  }
});
