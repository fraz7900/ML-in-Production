// The faults of round 1 that its table did not see (F-T-051-1040, 1066), adapted to the new script: mutants/41 to 48.
// (Two more of them are 06-running-is-healthy and 20-clean-start-gone in prepare.mjs.)
import { readFileSync, writeFileSync } from "node:fs";

const here = new URL("./", import.meta.url);
const script = readFileSync(new URL("../../projects/yaarian/infra/server/yaarian.sh", here), "utf8");
const FAULTS = {
  "41-image-not-compared": ['[[ -n $1 && $c_image == "$1" && $c_state', "[[ -n $1 && $c_state"],
  "42-no-restart-limit": [" && ((c_restarts < max_restarts)) && answers", " && answers"],
  "43-failed-server-left-running": ['  stop_server || fail "failed_server_not_stopped: it may still be starting again; see \\`server logs backend\\`"\n', ""],
  "44-stop-limit-30": ["limit=90 compose stop", "limit=30 compose stop"],
  "45-live-not-asked": ['"${all_images[@]}" "$live" "$ready"', '"${all_images[@]}" "$ready"'],
  "46-up-without-flags": ["up -d --no-deps --force-recreate --pull never backend", "up -d backend"],
  "47-hup-not-caught": ["exit 1' INT TERM HUP", "exit 1' INT TERM"],
  "48-group-may-read": ["8#044) == 0", "8#004) == 0"],
};
for (const [name, [from, to]] of Object.entries(FAULTS)) {
  if (script.split(from).length !== 2) throw new Error(`not exactly once: ${name}`);
  writeFileSync(new URL(`mutants/${name}.sh`, here), script.replace(from, () => to), { mode: 0o755 });
}
console.log("made", Object.keys(FAULTS).length);
