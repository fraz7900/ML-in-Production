// Round 2 review of T-051 H4a. From projects/yaarian, under the lock:
//   node ../../data/h4a-review2/case.mjs <image|image-r1> <case>
// Builds yaarian-backend:h4a-rev2-o with one planted fault (no network), runs the proof on it, removes only that tag.
import { spawnSync } from "node:child_process";

const [folder, name] = process.argv.slice(2);
const TAG = "yaarian-backend:h4a-rev2-o";
const REVIEW = "../../data/h4a-review2";
const docker = (...args) => {
  const { status, stdout, stderr } = spawnSync("docker", args, { encoding: "utf8" });
  if (status !== 0) throw new Error(`docker ${args[0]} failed: ${stderr || stdout}`);
};
console.log(`[review] case ${folder}/${name}`);
docker("build", "--pull=false", "--network", "none", "--build-arg", `${folder === "image" ? "CASE" : "PLANT"}=${name}`,
  "-t", TAG, `${REVIEW}/${folder}`);
try {
  spawnSync(process.execPath, [`${REVIEW}/verify.mjs`, TAG], { stdio: "inherit" });
} finally {
  docker("image", "rm", TAG);
}
