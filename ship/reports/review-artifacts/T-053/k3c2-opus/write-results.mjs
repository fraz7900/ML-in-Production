// node data/k3c2-opus/write-results.mjs : writes data/t053-k3c2-opus-r1.json. The numbers of the runs are read from the logs.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const log = (name) => readFileSync(`${here}logs/${name}.log`, "utf8");
const count = (name) => log(name).split("\n").filter((line) => /^\s+(Test Files|Tests)\s/.test(line)).map((line) => line.trim()).join(", ");
const S = "projects/yaarian/services/backend/src/staff/";
const P = "data/k3c2-opus/";
const list = [
  [676, "MAJOR", "new", `${S}menu.ts`, 95, "After a closing that was done, Ctrl-C says \"The last decision was not done.\", or nothing at all",
    "[ordinary mistake] menu.ts calls act.closeAccount and act.invite itself and never tells onDecision, which every decision in decisions.ts does through track(). main.ts prints its last line from that state. Real command in tmux: a ban answered \"It changed meanwhile\", then a lost phone, `close`, the code is on the screen, Ctrl-C: the terminal says \"The last decision was not done.\" and the account is closed. Second case: Ctrl-C while the closing waits for the key of the account: the command goes on, closes the account, makes a code that nobody ever sees, and ends with 130 without a word. With SIGTERM and a closed terminal it is the same state. This is what must never happen: the screen says \"not done\" when it was done. Proposal: run both through track() (exported from decisions.ts), set \"idle\" on entering both menus, and after Ctrl-C make no code any more.",
    `${P}terminal.probe.test.ts (LAST DECISION, CTRL-C WHILE CLOSING), way.probe.test.ts (PROGRESS); ${P}logs/terminal.log, way.log`],
  [677, "MAJOR", "new", `${S}read.ts`, 239, "Looking a person up by handle leaves no line in the staff log",
    "[missing context] findByHandle shows whether a handle exists, its status, since when, and the day the person last used the app, and writes nothing: 0 lines after two look-ups. K3 brief, K3a point 6: \"First the log, then the screen. No line, no text.\" read.ts lines 2 to 4 say it of every answer, and store.ts lines 11 to 13 name the only exceptions (reading again what is on the screen already), which this is not. Anybody with the command can look through handles without a trace. Against MAJOR: k3c-brief does not repeat the rule for this screen, and I found no decision that lifts it. A `list` line (no account, no migration) would keep the rule; a line with the account needs a migration and a decision. The second look before the closing needs no line.",
    `${P}way.probe.test.ts (LOOKUP LOG); ${P}logs/way.log`],
  [678, "MINOR", "new", `${S}menu.ts`, 72, "For an account that is closed already a linked code is one \"yes\" away, with nothing that helps to be sure who it is",
    "[missing context] The reader sees only \"That account is already closed. Make a linked invitation code now? Type yes\": not the handle as stored, not since when, not that the person deleted it, not \"Only go on if you know this person and they asked you themselves\", not what comes back. A slip in the handle that meets another closed account gives the code of a stranger's line: whoever uses it gets the stranger's blocks and restrictions, and the stranger can get no code any more (\"already has a newer living account\"). The same screen as for a living account would do.",
    `${P}way.probe.test.ts (CLOSED ACCOUNT)`],
  [679, "MINOR", "new", `${S}menu.ts`, 37, "The first question does not say why it matters, and \"no\" in a hurry lets a blocked person back to those who blocked them",
    "[missing context] Tried over HTTP: with \"no\" the new account has 0 blocks and 0 restrictions, sees the profile of a person who had blocked it (200) and can send a friend request (201); the old account stays active. The brief asks for this question only, so it is no broken criterion, but the sentence is not enough. Proposal: before a plain code say \"A plain code brings no blocks along. If they had an account, go back and answer yes.\" and ask for the word `new`. \"y\", \"Yes\", \"NO\", \"n\" go back to the menu without a word; this errs on the safe side but looks like a fault.",
    `${P}way.probe.test.ts (WRONG FIRST ANSWER); ${P}logs/way.log`],
  [680, "MINOR", "new", `${S}menu.ts`, 71, "Where the newer account is suspended or banned the screen says \"already has a newer living account\"",
    "[ordinary mistake] hasLivingOnLine is true for every account that is not closed. The reader who typed the old handle of somebody banned is not told of the ban, and may think a plain code harmless, which brings the person back in. makeInvitation tells barred from still_living since F-T-053-534; the screen returns before it asks. Give the status of the newer account.",
    `${P}way.probe.test.ts (BARRED NEWER)`],
  [681, "MINOR", "new", `${S}menu.ts`, 100, "Three sentences after an unknown or refused step do not show the way on",
    "[ordinary mistake] (a) Closing unknown, account closed: \"It is not known whether it was closed. Now the person is closed. Look again in a minute.\" Nothing says that no code was made and that \"Somebody lost their phone\" with the same handle makes it. (b) Plain code unknown: \"Look again in a minute\", but there is no place to look; line 31. Say as line 49 does that nobody can see it and a new one is to be made. (c) Line 53 says \"You can make a linked code again\" for every refusal after the closing, also for still_living and barred, where that cannot work. What the screen says about done and not done was right at all 25 cuts.",
    `${P}cuts.probe.test.ts; ${P}logs/cuts.log; way.probe.test.ts (THE PHONE REGISTERS BETWEEN)`],
  [682, "MINOR", "new", `${S}k3c2-codes.test.ts`, 71, "13 of 16 planted faults leave the slice's tests green, among them closing by the first letters of a handle and a code that is not linked",
    "[ordinary mistake] All loaded. Green: the handle matched by its beginning (the wrong account is closed), any word but \"no\" closes, the code after a closing is a plain one (blocks are lost), one day instead of 14, unknown closing told as \"Nothing was done\", unknown code told as \"No code was made\", the handle printed without its frame, no sentence on what comes back, no account age, the newer account ignored, capitals matter, the second look without the id, no clearing before the code. Only this file goes through the two menus. The code is right today at each of them. K3c asks for one fault for each promise.",
    `${P}faults.mjs, run-faults.mjs; ${P}logs/faults-slice.log`],
  [683, "MINOR", "new", "projects/yaarian/services/backend/README.md", 424, "The README says that the command cannot make codes or close an account, and names a column that does not exist",
    "[ordinary mistake] Line 424: \"It cannot ... make invitation codes or close an account\"; both are in the menu now and are described nowhere, nor what to do after an unknown closing. Line 68, new in this slice: `linked_account_id`; migration 039 has `after_account_id`.",
    "Read beside migrations/039_linked_invitations.sql:3"],
  [684, "MINOR", "new", `${S}read.ts`, 254, "The look-up by handle goes out without the strict shape, and its handle is a plain string",
    "[ordinary mistake] read.ts lines 3 and 4: every answer is parsed by a strict shape. findByHandle returns the row as it came, FoundByHandle.handle is a string and not `Theirs`, so the compiler no longer refuses to print it unframed (fault handle-unframed is green), and read-shape.test.ts does not call it. Nothing too much comes out today.",
    `Read; ${P}logs/faults-slice.log (handle-unframed)`],
  [685, "MINOR", "new", `${S}menu.ts`, 83, "With INVITATION_REQUIRED off the screen promises blocks that do not come along",
    "[missing context] \"Blocks and call restrictions carry over with the linked code\" is untrue while the setting is off: the server does not read the code (README line 66, D-547). The command has the server's settings and does not look. Read, not run. Refuse the linked code, or say so on the screen, while the setting is off.",
    "Read: auth/replace.ts:92 to 105, main.ts:33"],
];
const old = [
  [601, "open", `${S}codes.test.ts`, 267, "Concurrent tests can release the wrong lock barrier or time out",
    "Fixed in k3c1b.test.ts: both polls name the database and the key. Not done in codes.test.ts: the loops at 267, 317 and 361 still go on after 200 turns without a match."],
  [602, "OPEN602", `${S}k3c1b.test.ts`, 249, "The call test accepts a missed immediate wake-up", "NOTE602"],
  [603, "fixed", `${S}codes.ts`, 53, "Issuance and registration use different definitions of newest",
    "Fixed: both by lock_seq. FAULT603"],
  [604, "open", "projects/yaarian/services/backend/README.md", 68, "The invitation storage and deletion notes still describe plain codes only",
    "The linked exception and the order of the rollout are in. The column has a wrong name, see F-T-053-683."],
];
const [s602, n602, f603] = JSON.parse(readFileSync(`${here}old-points.json`, "utf8"));
const findings = [
  ...list.map(([n, severity, cls, file, line, title, evidence, test]) => ({ id: `F-T-053-${n}`, severity, class: cls, status: "open", file, line, title, evidence, test, decision: null })),
  ...old.map(([n, status, file, line, title, evidence]) => ({ id: `F-T-053-${n}`, severity: "MINOR", class: "new",
    status: status.replace("OPEN602", s602), file, line, title,
    evidence: evidence.replace("NOTE602", n602).replace("FAULT603", f603), test: `${P}logs/faults-slice.log`, decision: null })),
];
const summary = `FAIL. T-053 K3c2, round 1, fresh Opus, diff 23225541..c27bec2f and the merge 23225541. Two MAJOR (676, 677), eight MINOR (678 to 685). `
  + `The merge brings exactly the 341 changed lines of d4c1ef37..8fbfe94f, nothing lost or doubled. The closing and the code themselves are right: whole way over HTTP, 25 cuts of the database, 8 races, code never left on the screen, in the scrollback, the server's log or the shell's history. `
  + `Own run of src/staff, auth/invit*, replace*, close*, one worker: ${count("suite")}. Typecheck clean. 16 faults of my own in the slice, all loaded, 3 red. No full backend run.`;
writeFileSync(`${here}../t053-k3c2-opus-r1.json`, `${JSON.stringify({ summary, findings }, null, 1)}\n`);
console.log(summary, findings.length);
