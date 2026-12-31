// Writes result.json. Usage: node result.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const S = "projects/yaarian/infra/server/yaarian.sh";
const R = "projects/yaarian/infra/server/README.md";
const T = "projects/yaarian/scripts/server-command.test.ts";
const M = "[missing context]";
const O = "[ordinary mistake]";
const closed = (n, severity, file, line, title, evidence, test) =>
  ({ id: `F-T-051-${n}`, severity, class: "new", status: "closed", file, line, title, evidence, test, decision: "Closed at this head." });
const open = (n, klass, file, line, title, evidence, test, decision) =>
  ({ id: `F-T-051-${n}`, severity: "MINOR", class: klass, status: "open", file, line, title, evidence, test, decision });

const findings = [
  closed(1275, "MINOR", S, 358, "a paused server is called not running", `${M} status says \`server: paused\` and leaves the \`server up -d\` line out. Broken with the old script, holds with this one.`, "probes.mjs 1275"),
  closed(1276, "MINOR", R, 40, "the way by hand sets no mark", `${M} Step 4 sets the started mark before the start, with the id as \`docker image ls\` shows it (12 characters, Docker 29.10).`, "README lines 36 to 41, read; real.mjs uses the same id"),
  closed(1277, "MINOR", S, 341, "not known beside a refusal ends with 0", `${O} Same as 1300.`, "probes.mjs 1300/1277"),
  closed(1278, "MINOR", S, 261, "a stop that was not seen is called not stopped", `${O} Now \`old_server_not_seen_stopped: it may be stopped; see status\`.`, "probes.mjs 1278"),
  closed(1279, "MINOR", S, 113, "a /readyz that hangs is called docker_does_not_answer", `${M} The question ends itself after 5 s with 3.`, "probes.mjs 1279; real.mjs, set o1"),
  closed(1280, "MINOR", T, 283, "four planted faults leave the table green", `${O} Each of the four planted again: its row turns red.`, "faults-known.mjs"),
  closed(1281, "MINOR", S, 250, "`back X` would start it, although X runs", `${O} Now \`only back X starts it\`, true in both states.`, "probes.mjs 1281/1282"),
  closed(1282, "MINOR", S, 92, "the answer names another tag than the typed one", `${O} \`deploy again\` ends with \`ready: again\`.`, "probes.mjs 1281/1282"),
  closed(1300, "MAJOR", S, 341, "a refusal hides a service that could not be asked", `${O} Exit 1 and \`redis: not known\` beside \`postgres_not_healthy\`; exit 0 with the old script.`, "probes.mjs 1300/1277"),
  closed(1301, "MAJOR", S, 78, "a failed name look-up is blank", `${O} Every image-inspect call of status, back and deploy failed in turn, also beside a refused precondition: always exit 1, never \`(commit )\`.`, "probes.mjs 1301"),
  closed(1302, "MAJOR", S, 375, "status names the wrong image for `server up -d`", `${O} The line is left out when the settings name another image.`, "probes.mjs 1302"),
  closed(1303, "MINOR", S, 127, "an empty health answer is a refusal", `${O} Now \`not known\`, exit 1.`, "probes.mjs 1303"),
  closed(1304, "MINOR", T, 595, "the second cut can miss", `${O} Both runs are asserted to have been killed, else the distance is halved from the same state. Read, and green.`, "table"),
  closed(1305, "MAJOR", S, 105, "a never-started container gives a permission that is gone a moment later", `${O} Refused by status and back alike, with \`migration_unknown\`, also beside a running server; the same container started once does count.`, "probes.mjs 1305; real.mjs, set o2"),
  closed(1306, "MAJOR", R, 38, "the way by hand skips a migration committed after the refusal", `${O} After the stop the same command and status name both files, asked under the lock. What the new text says too much is F-T-051-1373 and 1374.`, "probes.mjs 1306"),
  closed(1307, "MINOR", T, 44, "the judge accepts a deploy of what only back may start", `${O} The fault planted again: the judge itself says \`deploy lacks\`. It counts what it started and what :live named, not the script's marks.`, "faults-known.mjs"),
  closed(1308, "MAJOR", S, 271, "the wait sleeps after its deadline", `${O} From the first question of the wait to the stop about 4.0 s for a wait of 4 s (5 s before).`, "probes.mjs 1308"),
  open(1373, "new", R, 38, "The way by hand says that only `migration_changed` hides files: `image_without_commit` names none at all, and `migration_no_back` hides `migration_mixed`",
    `${O} The rule asks for the commit first and ends there. Real Docker, server stopped, database at 048: \`back t051-h1e\` says only \`image_without_commit: t051-h1e (commit )\`; that image ends at 028, so all of 029 to 048 are missing and none is named. Whoever takes that for the complete list starts it by hand without the steps that the later files ask for. In the pretended Docker also: with 048 \`no\` and a 049 of the image's own, only 048 is named. MINOR and not MAJOR: the command itself refuses and starts nothing; it takes an image built without the README's GIT_COMMIT, which check:image fails, and a person who starts it by hand although no file was named. Such images exist: four of the eight yaarian-backend images on this computer say no commit (first-test, t051-h1d, t051-h1dr, t051-h1e). Not worse than before this repair, when the README had the same gap without saying "only".`,
    "real.mjs, set o2 (`back t051-h1e`); probes.mjs Q1 and Q2",
    "One README sentence: `image_without_commit` names no file, so do not start such an image by hand, build it again with its commit; and `migration_mixed` shows only once nothing else is refused."),
  open(1374, "new", R, 38, "Two places of the way by hand cannot be finished when the other image is the chosen one: `migration_changed` never goes away, and a damaged image sends the reader in a circle",
    `${M} (1) Step 2 says: remove the wrong mark and run the command again until \`migration_changed\` is no longer named. Where the wrong image is \`:live\` and in the stopped container, which is the usual place after a start by hand, it still counts without its mark: the same refusal comes again, however often. Seen on real Docker (\`deploy m\`, stop, again, \`docker rmi ...:started-<id of y>\`, again: three times the same line) and the other way round in the pretended Docker. (2) Line 33 sends a damaged image that \`:live\` or a container holds to this way by hand, and step 3 there says not to go on at \`image_not_read\`. MINOR: nothing wrong is started and no data are touched; it costs a person time while the server is stopped (step 1 has stopped it), and going on to steps 4 and 5 anyway, or a new file name, ends it.`,
    "real.mjs, set o2 (`deploy ~m` three times); probes.mjs Q3, Q3b, Q4",
    "README: an image also counts while it is `:live` or in a container, so for these two cases set `:live` to the wanted image and `docker rm` the stopped container first, then run the command again."),
  open(1375, "new", T, 423, "Four of my four planted faults leave the whole table green",
    `${O} Whole table, one fault at a time: (1) a started mark that Docker refused is passed over; (2) a failed new server that still runs after its stop is not noticed; (3) status does not count that the running image's name could not be asked (exit 0 beside a refused precondition); (4) status does not wait for the lock of a start that was cut off. The script is right in all four (rows.mjs: each row holds with the script and breaks with its fault); the table would not notice if a later change broke them. (2) and (4) belong to lines of this repair (stop_server, psql_in_set). No existing row is weaker than at edfa284ee: rows, their commands and expectations are unchanged, one row added with "between the two" is left out of the status rows. The judge: I found no start that the rule forbids and it passes.`,
    "faults.mjs; rows.mjs has one ready row for each",
    "Take over the four rows of rows.mjs. No change of the script."),
];
const verdict = findings.some((f) => f.status === "open" && ["BLOCKER", "MAJOR"].includes(f.severity)) ? "FAIL" : "PASS";
writeFileSync(fileURLToPath(new URL("result.json", import.meta.url)), JSON.stringify({ slices: [{ slice: "deploy-back",
  head: "be63e2a3c927ea708807e5bdfbedfb2bd695e1f0", base: "edfa284ee81c1e3ef320e1b35a9827d2d6d27c14", verdict,
  summary: "PASS: all 17 old findings closed, three new MINOR (two in the README's way by hand, one in the table), no open BLOCKER or MAJOR. Every reproduction is broken with the script of edfa284ee and holds at this head. Table 118 of 118, migration-back 2 of 2, typecheck, lint, bash -n: exit 0. Real Docker: a failed deploy that goes back by itself, a never-started container beside the real one with its control, a /readyz that hangs, the 10 s wait for the lock with and without a running server.", findings }] }, null, 2) + "\n");
console.log(verdict, findings.length);
