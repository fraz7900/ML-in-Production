// Review scratch: runs the edited existing tests (consentContract included) on the old source and on chosen mutants.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(app, "data/mutants");
const BASE = "0f49267e";
cpSync(join(app, "../../services/backend/test-fixtures"), join(out, "services/backend/test-fixtures"), { recursive: true });
const tests = ["unknownFields", "apiClient", "callApi", "consentContract", "handleBookSession", "profileSetup"];
const plain = ["00-control", "07-no-strict-parse", "10-loose-error-body", "11-replies-not-dropped", "12-frames-not-dropped", "13-offer-any-friendship"];
for (const name of [...plain, "old-source"]) {
  const root = join(out, "r2", name);
  mkdirSync(root, { recursive: true });
  const from = name === "old-source" ? app : join(out, name);
  for (const dir of ["src", "test-support"]) cpSync(join(from, dir), join(root, dir), { recursive: true });
  for (const test of tests) cpSync(join(app, "__tests__", `${test}.test.ts`), join(root, "__tests__", `${test}.test.ts`));
}
for (const file of ["src/api/client.ts", "src/api/endpoints.ts", "src/events/serverEvents.ts"]) {
  const text = execFileSync("git", ["show", `${BASE}:projects/yaarian/apps/mobile/${file}`], { cwd: app, encoding: "utf8" });
  writeFileSync(join(out, "r2/old-source", file), text);
}
console.log(readFileSync(join(out, "r2/old-source/src/api/client.ts"), "utf8").includes("parseServerData") ? "BAD" : "old source in place");
