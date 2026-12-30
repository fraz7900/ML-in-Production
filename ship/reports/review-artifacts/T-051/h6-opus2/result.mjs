// Writes result.json beside this file. Run: node data/h6-review2/result.mjs
import { writeFileSync } from "node:fs";

const script = "projects/yaarian/infra/server/yaarian.sh";
const readme = "projects/yaarian/infra/server/README.md";
const table = "projects/yaarian/scripts/server-command.test.ts";
const lines = "projects/yaarian/services/backend/src/migration-back.test.ts";
const context = "[missing context]";
const ordinary = "[ordinary mistake]";
const id = (n) => `F-T-051-${n}`;

const closed = (n, severity, file, line, title, evidence, test, tag = ordinary) =>
  ({ id: id(n), severity, class: "new", status: "closed", file, line, title, evidence: `${tag} Closed. ${evidence}`, test, decision: "none needed" });
const open = (n, severity, cls, tag, file, line, title, evidence, test, decision) =>
  ({ id: id(n), severity, class: cls, status: "open", file, line, title, evidence: `${tag} ${evidence}`, test, decision });

const roundOne = [
  closed(1030, "MAJOR", script, 172, "A cut-off or failed back past a `yes` migration was refused when run again",
    "Round 1 case green in both forms; on the real set, SIGINT in the wait of back past `yes`, then back again: it goes on and does not turn round.", "probe.test.ts 1030 (two cases); real.mjs"),
  closed(1031, "MAJOR", script, 238, "A migration that commits between the question and the stop was not seen",
    "The database is asked again after the stop, with the migration lock. Real set: SIGINT in the wait of a 4 s `back: no` migration, back at once: refused after the stop, server left stopped. Round 1 cases green. What this second refusal does to the marks is the new 1130.", "probe.test.ts 1031/1050/1064; real.mjs", context),
  closed(1032, "MAJOR", script, 409, "Saving the settings as a new file took the lock away",
    "The lock is now /run/lock/<project>-command.lock and does not depend on the settings file. By the builder's case and by reading.", "server-command.test.ts"),
  closed(1033, "MAJOR", script, 383, "status said `back would start: X` where back is refused",
    "The original cause is gone: status uses the same `allowed` as back. Round 1 case green. The same words from other causes are new: 1131 and 1132.", "probe.test.ts 1033/1055"),
  closed(1034, "MINOR", script, 172, "The first `yes` of two images won",
    "Every kept image is asked and a `no` or a different file refuses. By the builder's case and by reading.", "server-command.test.ts"),
  closed(1035, "MINOR", lines, 1, "The check in services/backend was not what the script accepts",
    "2 of 2 pass; both now strip only the carriage return.", "migration-back.test.ts"),
  closed(1036, "MINOR", script, 220, "A mark left by a cut hid a version put in by hand",
    "By the builder's case and by reading; real set: after the way by hand the version is taken over. Rests that remain: 1137 and 1138.", "server-command.test.ts; real.mjs"),
  closed(1037, "MINOR", script, 339, "Three more words that were false in some state",
    "The three are right now, by the builder's cases and by reading. Other false words are 1133 to 1136.", "server-command.test.ts"),
  closed(1038, "MINOR", script, 16, "Exported functions of the caller's shell took the place of commands",
    "Clean start cases green (relative path, blank in the path, no HOME, exported functions); taking the clean start out (fault 20) is seen.", "probe.test.ts; server-command.test.ts; fault 20"),
  closed(1039, "MAJOR", script, 76, "Two containers after a cut ended every command with docker_does_not_answer",
    "Real set with a second container: status names it, back removes it. What `deploy` of the running version leaves is 1141.", "real.mjs", context),
  closed(1040, "MINOR", table, 1, "Ten of nineteen planted faults left the table green",
    "All ten planted again in the new script: every one is seen. Other gaps are 1142.", "faults.mjs"),
  closed(1041, "MINOR", readme, 40, "The way out of a cut-off first start ended in an error",
    "The text is new and the way by hand was tried on the real set. Its first way (`deploy` a corrected version) does not work in the state of 1130.", "real.mjs"),
  closed(1042, "MINOR", readme, 30, "`yes` on every file does not cover two steps back", "Said now. By reading.", "reading", context),
  closed(1050, "MAJOR", script, 238, "An interrupted start could commit a forbidden migration after the check", "Same as 1031.", "probe.test.ts 1031/1050/1064; real.mjs", context),
  closed(1051, "MAJOR", script, 184, "A failed retry could replace the verdict for an installed migration",
    "A different file under the same name now refuses. Case green on the stand-in only, not tried on the real set.", "probe.test.ts 1051", context),
  closed(1052, "MAJOR", script, 409, "Saving the settings by rename admitted two commands", "Same as 1032.", "server-command.test.ts"),
  closed(1053, "MAJOR", script, 91, "Docker's stored health was taken without asking /readyz", "Case green; taking the question out (fault 11) is seen.", "probe.test.ts 1053; fault 11"),
  closed(1054, "MAJOR", script, 210, "A cut between two tag writes of back lost the version to go back to",
    "Case green; the builder's rows that cut at every call pass (five rows, 134 to 222 s); 72 random walks lost no version.", "probe.test.ts 1054/1061; walk.py"),
  closed(1055, "MAJOR", script, 383, "status promised a way back that the command refuses", "Same as 1033.", "probe.test.ts 1033/1055"),
  closed(1056, "MINOR", lines, 1, "The migration test accepted a yes line that back rejects", "Same as 1035.", "migration-back.test.ts"),
  closed(1057, "MINOR", script, 16, "An exported function could change the result before env -i", "Same as 1038.", "server-command.test.ts; fault 20"),
  closed(1058, "MAJOR", script, 257, "deploy overwrote the history before it set its mark", "By the builder's cut rows and by reading.", "server-command.test.ts"),
  closed(1059, "MAJOR", script, 220, "A mark hid a healthy version from the next deploy", "By the builder's cases and by reading.", "server-command.test.ts"),
  closed(1061, "MAJOR", script, 315, "back run again after a cut could turn round",
    "Case green; fault 09 is seen; real set right. The rest of it is the known 1225, not counted here.", "probe.test.ts 1054/1061; fault 09; real.mjs"),
  closed(1062, "MAJOR", script, 172, "back run again overlooked the image that holds the yes line", "Same as 1030.", "probe.test.ts 1030; real.mjs"),
  closed(1063, "MAJOR", script, 368, "status took a failed question to Docker for an unhealthy service",
    "Fault 19 is seen by the table. For /readyz the same confusion remains: 1136.", "server-command.test.ts; fault 19"),
  closed(1065, "MINOR", readme, 33, "The recipe by hand did not say to settle every crossed migration", "Said now. By reading.", "reading", context),
  closed(1066, "MINOR", table, 1, "The table did not see the restart threshold taken out", "Faults 42 and 43 are seen.", "faults.mjs"),
];

const added = [
  open(1130, "MAJOR", "new", context, script, 238,
    "After a deploy that is refused after the stop, deploy and back refuse every version, also the one whose migration is applied",
    "Reproduced on the real set twice, each at the first try. A deploy of N is cut in the wait, N's migration commits; deploy of the corrected build Y (same migration name, changed text) passes the first question, stops the server and is refused at the second one: `migration_changed ... The server is left stopped; see README.md`. `:pending-deploy` = Y stays, although Y never started, and counts as a kept image (184 to 188). From then on `back`, `deploy Y` and `deploy N` are all refused, N being the very image whose file was applied. The server is down. README line 40 names as the first way a `deploy` of a version that has the database's migrations: that is N, and it is refused. Only the way by hand works (tried). Breaks that documented way. Fix: when the second question refuses and nothing was started, put the mark back to what it was before; or do not count a marked version that never started as a kept image. Add the case to the table.",
    "probe.test.ts 1130; walk.py seed 4; real.mjs (order in evidence.md)", "repair before merge"),
  open(1131, "MAJOR", "new", ordinary, script, 342,
    "status promises a way back when the settings file names another image, and back refuses it",
    "status keeps the answer of `settings_say_live` and looks only at 2; the answer 1 (another image than yaarian-server:live) is dropped. Real set: status exit 0, `back would start: t051-h3a`; back: `settings_image_not_live`. Settings files made from the example before this slice are in this state. Breaks the acceptance point that status says what back would do. Harm is low: back refuses before it changes anything. Fix: one line in status that says it, and `back is refused: settings_image_not_live`.",
    "probe.test.ts 1131; real.mjs", "repair before merge, small"),
  open(1132, "MINOR", "new", ordinary, script, 368, "status says `back would start: X` while Redis or Postgres is not healthy, and back refuses",
    "Red for both. The cause stands on the same screen, a few lines higher.", "probe.test.ts 1132 (two cases)", "orchestrator"),
  open(1133, "MINOR", "new", ordinary, script, 283, "A refused deploy says that `back` starts the version that is running already",
    "When the mark was left before the stop.", "probe.test.ts 1133", "orchestrator"),
  open(1134, "MINOR", "new", ordinary, script, 381, "status says `the chosen version failed` for a version that was only chosen by hand",
    "It was never started.", "probe.test.ts 1134", "orchestrator"),
  open(1135, "MINOR", "new", ordinary, script, 402, "status calls an image that could not be read a refusal, with exit 0",
    "`back is refused: image_not_read` where the rule of status is `not known` and exit 1.", "probe.test.ts 1135", "orchestrator"),
  open(1136, "MINOR", "new", ordinary, script, 359, "status shows `ready no` when Docker did not run the question",
    "A failed or hanging `docker exec` is not told apart from an answer of the server.", "probe.test.ts 1136", "orchestrator"),
  open(1137, "MINOR", "new", context, script, 98, "A version put in by hand that serves well after three restarts is called failed and is never taken over",
    "Docker's restart count is for the whole life of the container. Real set: status says `healthy yes, ready yes` and `the chosen version failed`; the next deploy failed and went back to the version before it. README line 33 says that it is taken over. Control with two restarts is right.", "probe.test.ts 1137 (two red, one control); real.mjs", "orchestrator"),
  open(1138, "MINOR", "new", context, script, 262, "After the way by hand the first deploy is refused once more, and `Nothing was changed` is false",
    "`keep` runs before the mark is settled, so the stale mark still counts; tags have moved by then. The second try works.", "probe.test.ts 1138", "orchestrator; goes with 1130"),
  open(1139, "MINOR", "new", context, script, 175, "When a kept image was removed by hand, every command says image_not_read without its name or a way out",
    "On the stand-in only, not tried on the real set.", "probe.test.ts 1139", "orchestrator"),
  open(1140, "MINOR", "regression", ordinary, script, 105, "Postgres or Redis created but never started: docker_does_not_answer, although Docker answers",
    "`health_of` reads .State.Health.Status without `{{if .State.Health}}`, which `look` has. Seen on the real set when a port was taken. Round 1 said postgres_not_healthy there.", "real.mjs step neverstarted", "orchestrator, one line"),
  open(1141, "MINOR", "new", ordinary, script, 264, "deploy of the running version leaves a second container, and status says `run the command again` for ever",
    "Real set. `back` or a deploy of another version removes it.", "real.mjs", "orchestrator"),
  open(1142, "MINOR", "new", ordinary, table, 1, "Faults that the table does not see",
    "Of 39 planted faults 24 are seen. Run against all rows and not seen: 08 :previous not asked for the line; 25 `already` leaves :live; 28 the container's image not asked. Not seen by the short rows, and by reading out of reach of the long ones (not run): 03, 10, 12, 13, 14, 15, 18, 21, 22, 24, 26, 27, named in evidence.md. No row compares the last line of status with what back then does after a cut. Chance: the cases with two commands rest on a stand-in that hangs for 8 s; a computer about four times slower than this one under load could turn them red.", "faults.mjs", "orchestrator"),
];

const result = {
  slices: [{
    slice: "deploy-back",
    head: "eb9217af8d3fe93c0d908a69092113de8baaff73",
    base: "4281ad5d470f80df260e03ddd100cb78e87cce91",
    verdict: "FAIL",
    summary: "All round 1 findings are closed. Two new MAJOR findings are open: 1130 (a deploy that is refused after the stop leaves the server down with every deploy and back refused) and 1131 (status promises a way back that back refuses because of the settings file). Eleven MINOR. Table 100 of 100 in parts, migration-back 2 of 2, typecheck and lint 0. No data was lost and no wrong version was started in any story.",
    findings: [...roundOne, ...added],
  }],
};

writeFileSync(new URL("result.json", import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
const count = (list, key, value) => list.filter((f) => f[key] === value).length;
console.log(`closed ${count(result.slices[0].findings, "status", "closed")}, open ${count(result.slices[0].findings, "status", "open")}, open major ${added.filter((f) => f.severity === "MAJOR").length}`);
