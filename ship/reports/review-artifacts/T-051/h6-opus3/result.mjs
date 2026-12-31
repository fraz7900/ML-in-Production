// Writes result.json. Usage: node result.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SH = "projects/yaarian/infra/server/yaarian.sh";
const minor = (n, file, line, title, evidence, test, decision) => ({ id: `F-T-051-${n}`, severity: "MINOR", class: "new", status: "open", file, line, title, evidence, test, decision });
const findings = [
  minor(1275, SH, 349, "status calls a paused server `not running` and says `server up -d` would start the chosen one; Docker refuses that",
    "[missing context] Real set: docker pause, then status, then the README's `server up -d`: `cannot start a paused container, try unpause instead`, exit 1. deploy handles the same state rightly (stops it, starts the new one).",
    "real.mjs docker:pause,@-backend-1 status server:up,-d,--no-deps,backend; probes.mjs P6",
    "Fix: say `server: paused` and leave the `server up -d` line out for that state."),
  minor(1276, "projects/yaarian/infra/server/README.md", 37, "The way by hand sets no started mark: used twice in a row, the image between is forgotten, and a changed migration under the same name is started afterwards",
    "[missing context] Real set and stand-in: by hand to y (its 048 is applied), by hand to t051-h9a, then status says `n: deploy` and `deploy n` starts it (exit 0), although n's 048 has other bytes. y itself had no mark at that point. For the other images `migration_unknown` says `no started image has this file`, which is false then. MINOR: the brief's rule counts only marks, :live and containers, and binds the command, not a person; the path needs two starts by hand in a row and then a file changed under its old name. The command itself did not shrink the counting set in any walk.",
    "probes.mjs P5; real.mjs deploy:t051-h9a server:stop,backend docker:tag,yaarian-backend:~y,@:live server:up,-d,--wait server:stop,backend docker:tag,yaarian-backend:t051-h9a,@:live server:up,-d,--wait status deploy:~n",
    "Fix: one more step in the way by hand: `docker tag yaarian-backend:<tag> yaarian-server:started-<id>` before `server up`, with how to read the id."),
  minor(1277, SH, 317, "status prints `not known` for a service and ends with 0 when another precondition is refused",
    "[ordinary mistake] Postgres not healthy and the inspect of Redis fails: `redis: not known`, exit 0. The brief: what could not be asked is not known `and the end is then exit 1`. Only `said == 2` sets `unknown`; a refusal (1) hides it. No promise is printed, so nothing wrong follows: MINOR.",
    "probes.mjs P1",
    "Fix: in status, set unknown=1 when one of health[...] is `not known`."),
  minor(1278, SH, 287, "`old_server_not_stopped` is said when the server did stop and only the look after it failed",
    "[ordinary mistake] stop succeeds, the next `compose ps` fails: `fault: old_server_not_stopped: nothing new was started`, while nothing runs. The person believes the old one still serves. The same function speaks for `failed_server_not_stopped`.",
    "probes.mjs P2",
    "Fix: `server_not_seen_stopped: it may be stopped, see status`."),
  minor(1279, SH, 109, "A running server whose /readyz hangs is called `docker_does_not_answer`",
    "[missing context] exec runs, node waits, the time limit ends it with 124, which `answers` counts as `Docker did not run the question`. deploy is refused until Docker's own health check says unhealthy, about a minute; then it goes on.",
    "probes.mjs P3",
    "Fix: a time limit of a few seconds inside the fetch, ending with 3."),
  minor(1280, "projects/yaarian/scripts/server-command.test.ts", 231, "Four of ten planted faults leave the table green (the rest of 1142)",
    "[ordinary mistake] Whole table, one fault at a time. Not seen: (1) the marks are set after `docker rm` instead of before; (2) a database without schema_migrations is a fault, so no first start on a new machine works: the stand-in always answers `t`; (4) one call may outlast what is left of the 60 s; (9) the first image's `yes` hides another image's `no` (1034, 1155): no row has two started images that disagree. Seen: 3, 5, 6, 7, 8, 10. The script is right in all four. The stand-in's judge counts by the script's own marks, so a mark that is lost is lost for the judge too.",
    "faults.mjs 1 2 4 9; probes.mjs P4 and P8 are ready rows for 2 and 9",
    "Fix: rows for P4 and P8; a cut at `rm` with a server started by hand; a check of the seconds asked for during the wait (`calls` has them)."),
  minor(1281, SH, 236, "After a normal `back X`, `deploy X` says `back X would start it` although X is running (1133 in a new form)",
    "[ordinary mistake] Real set: deploy y, back t051-h9a, deploy t051-h9a: `migration_missing_in_image: ... back t051-h9a would start it`. It runs already.",
    "real.mjs deploy:~y back:t051-h9a deploy:t051-h9a",
    "Fix: leave the last half sentence out when the image is the one in service."),
  minor(1282, SH, 81, "With two tags on one image the command answers with the other tag",
    "[ordinary mistake] `deploy again` ends with `ready: a`: name() takes the first yaarian-backend tag that Docker lists, not the typed one.",
    "probes.mjs P7", "Fix: say the typed tag for the target."),
];
const result = { slices: [{ slice: "deploy-back", head: "edfa284ee81c1e3ef320e1b35a9827d2d6d27c14", base: "376914760194a32fe97be0fbc382c8ca44a74008", verdict: "PASS",
  summary: "PASS: eight new MINOR, no BLOCKER or MAJOR. No state found in which the command itself starts a forbidden image or two servers, or makes the counting set smaller: reading, 46 random walks (322 commands, about a third with a cut or a failed call) with a judge of my own, 0 wrong, controls with planted faults 11, 9 and 1 wrong of 14; and real Docker. Table, migration-back test, typecheck, lint, scripts tsc, bash -n: exit 0.", findings }] };
writeFileSync(fileURLToPath(new URL("result.json", import.meta.url)), JSON.stringify(result, null, 2) + "\n");
console.log("findings", findings.length);
