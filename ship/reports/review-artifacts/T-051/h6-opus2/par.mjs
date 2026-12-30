// Runs independent parts side by side and prints each with its exit code and time. Usage: node par.mjs <part> [<part> ...]
//   probe:<name pattern>   the cases of probe.test.ts whose name matches
//   walk:<first>:<count>   random walks (walk.py), two at a time in each part
//   images                 the small test images
//   short | row:<pattern>  the builder's own table: all but, or only, the rows that cut at every call
//   vitest | typecheck | lint | bash     the other checks of the brief
//   real1:<step>,,<step>   steps of real.mjs, in order, on set 1, 2 or 3
//   mutate:<digits>:<digits>  planted faults
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const root = at("../../projects/yaarian/");
const LONG = "cut off at every call";
const tsx = (flag, file) => ["npx", ["--no-install", "tsx", flag, file], root];
const command = (part) => {
  const [verb, ...rest] = part.split(":");
  const text = rest.join(":");
  if (verb === "probe") return tsx(`--test-name-pattern=${text}`, at("probe.test.ts"));
  if (verb === "short") return tsx(`--test-skip-pattern=${LONG}`, "scripts/server-command.test.ts");
  if (verb === "row") return tsx(`--test-name-pattern=${text}`, "scripts/server-command.test.ts");
  if (verb === "walk") return ["python3", [at("walk.py"), rest[0], rest[1]], at("./")];
  if (verb === "images") return ["node", [at("images.mjs")], at("./")];
  if (verb === "vitest") return ["npx", ["--no-install", "vitest", "run", "src/migration-back.test.ts"], `${root}services/backend`];
  if (verb === "typecheck" || verb === "lint") return ["npm", ["run", verb], root];
  if (verb === "bash") return ["bash", ["-n", "infra/server/yaarian.sh"], root];
  if (/^real[123]$/.test(verb)) return ["node", [at("real.mjs"), ...text.split(",,")], at("./"), { ...process.env, SET: verb[4] }];
  if (verb === "mutate") return ["node", [at("faults.mjs"), ...rest], at("./")];
  throw new Error(`no such part: ${part}`);
};
const run = (part) => new Promise((resolve) => {
  const from = Date.now();
  const [program, args, cwd, env] = command(part);
  const child = spawn(program, args, { cwd, env: env ?? process.env });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
  child.on("close", (code) => {
    const seconds = ((Date.now() - from) / 1000).toFixed(0);
    const brief = part === "short" || part === "typecheck" || part === "lint";
    console.log(`===== ${part}: exit ${code}, ${seconds} s\n${brief ? out.slice(code ? -5000 : -300) : out}`);
    resolve(code);
  });
});
const codes = await Promise.all(process.argv.slice(2).map(run));
console.log("codes", codes.join(" "));
