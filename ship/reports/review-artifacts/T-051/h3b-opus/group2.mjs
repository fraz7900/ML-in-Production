// Side by side under one hold of the lock: typecheck, lint of the changed script, and the try-out stopped by SIGINT twice:
// while the door is being started, and while requests run. Then: what is left of those two runs?
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../projects/yaarian", import.meta.url));
const run = (name, command, args) => new Promise((resolve) => {
  const begin = Date.now();
  const child = spawn(command, args, { cwd });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => resolve(`######## ${name}: exit ${code}, ${((Date.now() - begin) / 1000).toFixed(0)} s\n${out.slice(-2500)}`));
});
const stopped = (name, word, wait) => new Promise((resolve) => {
  const child = spawn(process.execPath, ["--import", "tsx", "scripts/try-front-door.ts", "yaarian-backend:t051-h9a"], { cwd });
  let out = "", sent = 0;
  const read = (chunk) => {
    out += chunk;
    if (sent === 0 && out.includes(word)) { sent = Date.now(); setTimeout(() => child.kill("SIGINT"), wait); }
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  child.on("close", (code) => {
    const names = [...new Set(out.match(/yaarian-(?:door|set)-try-[0-9a-f]{8}/g))];
    const docker = (args) => execFileSync("docker", args, { encoding: "utf8" }).trim().replaceAll("\n", " ");
    const left = names.map((one) => [["ps", "-a"], ["network", "ls"], ["volume", "ls"]]
      .map((what) => docker([...what, "-q", "--filter", `label=com.docker.compose.project=${one}`])).join("")).join("");
    const folder = /settings file in (\S+);/.exec(out)?.[1] ?? "";
    resolve(`######## ${name}: exit ${code}, ${((Date.now() - sent) / 1000).toFixed(0)} s after the signal; left in Docker: ${left || "nothing"}; folder ${folder && existsSync(folder) ? "LEFT" : "gone"}\n${out.slice(-900)}`);
  });
});
const all = await Promise.all([
  run("typecheck", "npm", ["run", "typecheck"]),
  run("lint", "npx", ["--no-install", "eslint", "scripts/try-front-door.ts"]),
  stopped("SIGINT while the door starts", "the real settings are read", 350),
  stopped("SIGINT while requests run", "slow headers are cut", 0),
]);
for (const one of all) console.log(one);
