// Reviewer O: one planted fault at a time in the server's start, each put back before the next and also on a failure or a
// stop. Run from services/backend with the test database settings: node <this file>. Prints the rows of each run.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import net from "node:net";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const files = Object.fromEntries(["src/index.ts", "src/app.ts"].map((name) => [name, readFileSync(`${backend}/${name}`, "utf8")]));
const restore = () => { for (const [name, text] of Object.entries(files)) writeFileSync(`${backend}/${name}`, text); };
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { restore(); process.exit(1); });

const API_ERROR_LOST = ["src/app.ts", "  await app.listen({ host: \"127.0.0.1\", port });",
  "  await app.listen({ host: \"127.0.0.1\", port }).catch((error) => { throw error.port === port ? new Error(\"listen\") : error; });"]; // app.listen also passes on the webhook's error
// name, [file, from, to], whether another program holds 3001, the webhook's default port
const RUNS = [
  ["the webhook's error loses its code", ["src/app.ts", "      await listener.close();\n      throw error;", "      await listener.close();\n      throw new Error(String(error));"], false],
  ["the word is not on the list", ["src/index.ts", ", \"port_in_use\"];", "];"], false],
  ["the API port's error loses its code, 3001 free", API_ERROR_LOST, false],
  ["the API port's error loses its code, 3001 held", API_ERROR_LOST, true],
  ["every failure says port_in_use", ["src/index.ts", "?? \"startup_failed\"", "?? \"port_in_use\""], false],
];

const vitest = () => new Promise((resolve) => {
  const child = spawn("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2", "--reporter", "verbose",
    "src/app.test.ts", "-t", "prints only"], { cwd: backend, env: { ...process.env, NO_COLOR: "1" } });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.once("close", () => resolve(out));
});

try {
  // With a word behind the command only the runs whose name holds it.
  for (const [name, [file, from, to], held] of RUNS.filter(([name]) => name.includes(process.argv[2] ?? ""))) {
    if (files[file].split(from).length !== 2) { console.log(`${name}: NOT PLANTED`); continue; }
    const holder = held ? net.createServer((socket) => socket.destroy()) : undefined;
    if (holder) await new Promise((resolve, reject) => { holder.once("error", reject); holder.listen(3001, "127.0.0.1", resolve); });
    writeFileSync(`${backend}/${file}`, files[file].replace(from, () => to));
    const out = await vitest();
    restore();
    if (holder) await new Promise((resolve) => { holder.close(resolve); });
    console.log(`${name}:`);
    for (const row of new Set(out.split("\n").filter((line) => /^\s*[✓×].*prints only/.test(line)))) console.log(`  ${row.trim()}`);
  }
} finally {
  restore();
}
