// Reads the fault-*.log files (colour codes stripped) and prints, for each, which tests were red and with what.
import { readFileSync, readdirSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
for (const name of readdirSync(here).filter((file) => /^fault-.*\.log$/.test(file)).sort()) {
  const lines = stripVTControlCharacters(readFileSync(`${here}${name}`, "utf8")).split("\n");
  const loaded = lines.some((line) => line.startsWith("LOADED "));
  const tests = (lines.find((line) => /^ +Tests /.test(line)) ?? "").trim();
  const red = [...new Set(lines.filter((line) => /^ FAIL /.test(line)).map((line) => line.split(" > ").slice(-1)[0]))];
  const messages = [...new Set(lines.filter((line) => line.startsWith("AssertionError")))];
  console.log(`${name} loaded=${loaded} [${tests}]\n  red: ${red.join(" | ")}\n  ${messages.join(" / ")}`);
}
