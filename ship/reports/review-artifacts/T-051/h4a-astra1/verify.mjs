// From projects/yaarian, under the required flock. Observe only the backend
// of the project named by the proof. Count injected stderr lines without printing data.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
const proof = spawn("npx", ["--no-install", "tsx", "scripts/try-server-logs.ts", "yaarian-backend:h4a-rev-a"], {stdio:["ignore","pipe","inherit"]});
const finished = once(proof, "close");
let project, observed, count = 0, kind;
for await (const line of createInterface({input: proof.stdout})) {
  if (line.startsWith("project ")) project = /^project (yaarian-set-try-[a-f0-9]{8}),/.exec(line)?.[1];
  if (/FAIL|all well again|each container wrote|all checks ok|project /.test(line)) console.log(line);
  if (project && line.includes("all well again:")) {
    const follow = spawn("docker", ["logs","--follow",project+"-backend-1"], {stdio:["ignore","ignore","pipe"]});
    observed = once(follow, "close");
    createInterface({input:follow.stderr}).on("line", data => {
      const match = /^REVIEW-([a-z]+) (.+)$/.exec(data);
      if (match && match[2] !== "undefined") {
        kind = match[1];
        count++;
      }
    });
  }
}
const [code] = await finished;
if (observed) await observed;
console.log({kind,count,code});
process.exitCode = !count ? 2 : code;
