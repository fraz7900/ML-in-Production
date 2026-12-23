// Prints which tests turned red in each broken copy, from the report file vitest wrote there.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const copies = join(dirname(fileURLToPath(import.meta.url)), "copies");
for (const name of readdirSync(copies)) {
  const file = join(copies, name, "services/backend/.vitest/json/output.json");
  if (!existsSync(file)) { console.log(name, "no report"); continue; }
  const result = JSON.parse(readFileSync(file, "utf8"));
  const red = result.testResults.flatMap((f) => f.assertionResults).filter((t) => t.status === "failed").map((t) => t.title);
  console.log(`${name}: ${result.numPassedTests} green, ${red.length} red${red.map((t) => `\n    ${t}`).join("")}`);
}
