// Round 2 review of T-051 H4a. From projects/yaarian: node ../../data/h4a-review2/verify.mjs <image> [script]
// Runs the proof, prints what it prints, and counts by itself the planted lines in the log of the run's backend,
// before the last stop. Prints counts only, never a line of the log.
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";

const image = process.argv[2];
const script = process.argv[3] ?? "scripts/try-server-logs.ts";
const proof = spawn("npx", ["--no-install", "tsx", script, image], { stdio: ["ignore", "pipe", "pipe"] });
let errors = "";
proof.stderr.on("data", (chunk) => { errors += chunk; });
const ended = new Promise((resolve) => proof.on("close", resolve));
let project;
let planted = "not counted";
for await (const line of createInterface({ input: proof.stdout })) {
  console.log(line);
  project ??= /^project (yaarian-set-try-[a-f0-9]{8}),/.exec(line)?.[1];
  if (/^(ok  |FAIL) all well again/.test(line)) {
    const { stdout, stderr } = spawnSync("docker", ["logs", `${project}-backend-1`], { encoding: "utf8" });
    // Only for the changed Postgres (pg/): what it wrote of refused statements on messages, letters of values hidden.
    if (process.argv[3]) {
      const log = spawnSync("docker", ["logs", `${project}-postgres-1`], { encoding: "utf8" });
      const lines = `${log.stdout}\n${log.stderr}`.split("\n");
      const hidden = (one) => one.replace(/mk[a-z]{8,}/g, "<MARK>").slice(0, 260);
      lines.forEach((one, index) => {
        if (/canceling statement|INSERT INTO messages|with parameters/.test(one)) console.log(`[postgres ${index}] ${hidden(one)}`);
      });
    }
    planted =`${stdout}\n${stderr}`.split("\n").filter((one) => /REVIEW-|"planted":/.test(one)).length;
  }
}
const code = await ended;
console.log(`[review] exit ${code}, planted lines before the last stop: ${planted}`);
if (errors) console.log(`[review] stderr:\n${errors}`);
const left = spawnSync("docker", ["ps", "-a", "--format", "{{.Names}} {{.Status}}", "--filter",
  `label=com.docker.compose.project=${project}`], { encoding: "utf8" }).stdout.trim();
console.log(`[review] left of the run: ${left || "no container"}`);
