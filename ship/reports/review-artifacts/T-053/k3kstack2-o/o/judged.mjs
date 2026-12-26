// What I judged; write-results.mjs brings it into the form of data/reviews/.
import { existsSync, readFileSync } from "node:fs";
const rows = (table) => {
  const file = new URL(`own/${table}.tsv`, import.meta.url);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")) : [];
};
const green = (table) => rows(table).filter((r) => r[1] === "GREEN").map((r) => r[0].split(":").at(-1));
const T055 = (name) => /empty|bio/.test(name);
export const LEFT = green("wide");
const left053 = LEFT.filter((name) => !T055(name)), left055 = LEFT.filter(T055);
const planted = rows("near").length;
const S = "projects/yaarian/services/backend/src/staff/";
const P = "data/k3stack-o/";
const TRUTH = `${P}own/truth.probe.test.ts`, TTY = `${P}own/tty.probe.test.ts`, RACES = `${P}own/races.probe.test.ts`;
const FAULTS = `${P}own/run-faults.mjs, own/faults.mjs; own/near.tsv, own/wide.tsv, own/oldgreen.tsv`;

export const NEW_053 = [
  [690, "MAJOR", "new", `${S}menu.ts`, 115, "An account that WE closed is shown as closed \"by the person\"",
    "[ordinary mistake] closeForPerson (codes.ts:96) writes a row in account_erasures, and read.ts:76, 274 and 306 read any such row as deletedByPerson. So after a closing for a lost phone: menu 4 with the same handle says \"Closed: 2026-12-26 UTC (by the person).\", the report about that person says \"The person has deleted this account.\" (screens.ts:109) above its own line \"close_account\", and a second reader who was at the question reads \"The person has deleted this account. Nothing was done.\" (menu.ts:137). k3i-brief.md, 678: the screen says \"who closed it (the person or we) and when\". It is wrong EVERY time we closed the account, and the first place is exactly the way back that K3i sends the reader to (code not made, not known, run out, or lost: \"Make one from Somebody lost their phone with the same handle\"). What a reader would see: that the person themselves deleted the account, when a colleague did it minutes ago. Nothing wrong is decided from it: the code and the blocks are the same. The builder's test for 678 uses an account closed by a bare UPDATE and does not look at the words; both faults who-closed-never-said and who-closed-always-person stay green. The staff log has the line close_account with the account, which tells the two apart.",
    `${TRUTH} (closed by us because the phone was lost; a report about somebody whose account we closed; a second reader closes while the first reads the screen); ${P}logs/own-truth.log (BY US, REPORT AFTER OUR CLOSING, SECOND READER CLOSED)`],
  [691, "MAJOR", "new", `${S}menu.ts`, 210, "What became of a closing or a code is gone after the next failed reading: the rule of 573 holds in menus 1 and 2 and not in 3 and 4",
    "[missing context] The answers of inviteCode and lostPhone are a plain `notice` (menu.ts:209 and 210); only decisions on a report and lifts go into state.sticky. With the database away after a closing: main menu \"It is not known whether it was closed. Look again in a minute.\", the reader types 1, the reading fails, and the menu says only \"It could not be read. Nothing is shown.\". The same for \"The old account is closed. No code could be made now. You can make a linked code again from Somebody lost their phone.\". k3h-brief.md, 573: \"What is known about the last decision … stays on the screen through EVERY failed reading, however often the reader types again and whichever list is opened\"; k3i-brief.md, 676: closing and making a code \"are decisions like all others\". 573 was MAJOR for the same loss. How likely: it needs an outage that begins at a closing and one more key; the sentence has stood on the screen once, and Ctrl-C at that moment still gives the right last line, since the state is kept. Suspend, ban, preserve, close a report, empty and lift keep it through three failed readings (18 of 18 cases).",
    `${TRUTH} (lost, done; lost, ack; lost, rollback); ${P}logs/own-lost.log`],
  [692, "MINOR", "new", `${S}menu.ts`, 69, "Ctrl-C while the code itself is being made: a code is stored that nobody saw, and the last line says only \"The last decision was done.\"",
    "[missing context] isInterrupted is asked before the code is begun and not after. In the real command, with the table `invitations` held: `close`, then Ctrl-C (raw byte) or SIGTERM while the code waits: exit 130 or 1, the account is closed, 1 code is stored, and the only line is \"The last decision was done.\". It names neither the closing nor a code that nobody can see. The same with a plain code, and with a closed terminal (no line there, of course). By its letter this breaks k3i-brief.md 676 (\"After Ctrl-C, SIGTERM or a closed terminal no code is made any more\") and whoever grades by the letter comes to MAJOR. I set MINOR because the time is that of one statement (a wait of at most 2 s for a lock), the line is not untrue, nobody can use a code that nobody saw (only its hash is stored, 14 days), and the way back works: the same handle, `code`. Proposal: after act.invite ask isInterrupted once more and set a state of its own.",
    `${TTY} (A, B, I); ${P}logs/own-tty.log (CODE UNSEEN, LINKED; CODE UNSEEN, PLAIN; CLOSED TERMINAL)`],
  [693, "MINOR", "new", `${S}menu.ts`, 350, "After a lift the result stands there twice: \"Done.\" and \"Done.\"",
    "[ordinary mistake] bars() puts the answer into state.sticky AND keeps it in `notice`, and prints both. After every lift: \"Done.\" twice; after an unknown one the whole three sentences twice. The reports menu does not do it. Two ways for the same thing in one file.",
    `${TRUTH} (lift that worked, readings work); ${P}logs/own-truth.log (LIFT DONE)`],
  [694, "MINOR", "new", `${S}menu.ts`, 287, "After a decision that was done, opening another report that is gone, or about the reader, does not say why it is not shown",
    "[ordinary mistake] report() asks only whether the LAST decision was done or not known, not whether it was taken on this report. So minutes after a ban another line of the list, whose report is gone meanwhile, is answered with \"Only the report could not be shown.\" in place of \"That report is not there any more.\" (the same for \"That report is about you\" and \"Busy. Try again.\"). Not untrue, but \"Only\" points to a decision that has nothing to do with it.",
    `${TRUTH} (after a decision that was done, another report that is gone); ${P}logs/own-truth.log (LATER REPORT GONE)`],
  [695, "MINOR", "new", `${S}menu.ts`, 82, "Three refusals around a closing send the reader the wrong way or none",
    "[ordinary mistake] (a) After a closing whose code is refused because the person is back already (`still_living`) or barred, the state is closed_no_code, and Ctrl-C prints \"Make one from Somebody lost their phone with the same handle\", which cannot work there; the screen itself leaves that out rightly. (b) \"That account is already closed. Nothing was done.\" (menu.ts:138, 151): no word that `code` is the way on with the same handle. (c) \"That account is not there any more\" likewise. k3i-brief.md 681: \"Every sentence after an unknown or refused step says the way on; 'You can make a linked code again' only where that works\". The three sentences that 681 named are right now.",
    `${TRUTH} (setting off, own account, interrupted before the code, refused code); ${P}logs/own-truth.log (CODE REFUSED AFTER CLOSING, CLOSING REFUSED)`],
  [696, "MINOR", "new", `${S}k3h-missing.test.ts`, 41, `${left053.length} of my own faults in the lines of K3h and K3i turn no test of the staff command red`,
    `[ordinary mistake] ${planted} faults planted one by one, each proven loaded; those that the nearest tests left green were run against every other test that can load the file. Still green: ${left053.join(", ")}. GREENWORDS`,
    FAULTS],
];

export const OLD_053 = [
  [573, "fixed", `${S}menu.ts`, 288, "Held as a value. Suspend, ban, preserve, close a report, empty a bio and lift, each done, with its COMMIT unanswered and rolled back: the words stand in all four menus after three more failed readings, whichever list is opened (18 of 18). Old cuts probe: 80 of 80. Menus 3 and 4 came later and do not follow the rule: F-T-053-691.", `${TRUTH} (part 2); ${P}r2/cuts.probe.test.ts; ${P}logs/r2-cuts.log`],
  [556, "fixed", `${S}menu.ts`, 312, "livePairOf is read before each `m`. A 13th report that arrives at the last one is shown before the round begins again; closed and deleted ones are left out.", `${P}r2/flood.probe.test.ts, ${P}s53/flood.probe.test.ts; ${P}logs/r2-flood.log, s53-flood.log`],
  [577, "fixed", `${S}menu.ts`, 316, "`m` goes through the same question.", `${P}logs/r2-more.log`],
  [557, "fixed", `${S}menu.ts`, 311, "The notice is cleared before `m`.", `${P}logs/r2-more.log`],
  [558, "fixed", `${S}menu.ts`, 308, "`m` is taken only where it is offered.", `${P}logs/r2-more.log`],
  [559, "fixed", `${S}menu.ts`, 229, "The page is clamped and read again.", `${P}logs/r2-own.log`],
  [465, "open", `${S}terminal.ts`, 54, "[missing context] Better: a window that is narrow before or after the word is refused everywhere, with `close`, `code` and `new` too, also in the real terminal. Not done: \"the same after Ctrl-Z and `fg`, and no handle is drawn into a narrow window\" (k3h-brief.md). Real tmux: at \"Type empty\" Ctrl-Z, the window made 18 wide while the command stands still, `fg`: the change of size went to the shell, output.columns still says 80, so the question is drawn again and wraps, and the bio stands without its bar (\"s. Now: banned Don/e.\"); the word typed then is taken and the bio is emptied. The same way for every decision. By the letter of the brief of a last pass this is a broken criterion, so please look at the grade; I leave MINOR, as both reviewers had it: the reader has seen the whole question in a wide window just before, decides what they had read, and must narrow the window while the command is stopped. Repair: ask the size anew on SIGCONT (output._refreshSize or getWindowSize) before drawing.", `${TTY} (J); ${P}logs/own-tty-fg.log`],
  [549, "fixed", `${S}terminal.ts`, 43, "Nothing stays on the screen after Ctrl-Z.", `${P}r2/fg.probe.test.ts; ${P}logs/r2-fg.log`],
  [622, "fixed", `${S}terminal.ts`, 53, "Letters typed before Ctrl-Z are dropped: `clo`, Ctrl-Z, fg, `se`: \"Nothing was done.\".", `${TTY} (F); ${P}logs/own-tty.log`],
  [623, "fixed", `${S}menu.ts`, 319, "After `no` the reader stays on the report, and the next `m` goes past the declined one.", `${P}logs/r2-flood.log, s53-adapt.log`],
  [571, "fixed", `${S}decisions.ts`, 297, "Closing and preserving compare with what is on the screen, before the question and in the transaction. Two readers at once at each step: nothing is written on a state that was not shown.", `${P}logs/s53-a5.log, r2-stale.log, own-races.log`],
  [572, "fixed", `${S}decisions.ts`, 353, "The question says that the account is deleted.", `${P}logs/s53-g.log`],
  [574, "fixed", `${S}read.ts`, 293, "One statement; total and rows agree at every reading while others suspend and lift, also on an empty page.", `${RACES} (lists); ${P}logs/own-races.log`],
  [576, "fixed", `${S}decide.ts`, 102, "The number of the bar's log line is compared.", `${P}logs/s53-g.log`],
  [575, "fixed", `${S}decisions.ts`, 246, "A note that cannot be seen is refused.", `${P}logs/s53-own.log`],
  [546, "fixed", `${S}read.ts`, 106, "7645 comparisons, none wrong.", `${P}logs/r2-histories.log`],
  [547, "fixed", `${S}decisions.ts`, 355, "The question names the living account.", `${P}logs/r2-anew.log`],
  [548, "fixed", `${S}decisions.ts`, 153, "After \"It changed meanwhile\": state, reason, end; for a report both facts.", `${P}logs/r2-now.log, r2-stale.log`],
  [550, "fixed", `${S}decisions.ts`, 316, "Every question begins with `idle`, the one on a bio too. Real terminal: done, then a cut at the next question prints no word about the earlier decision.", `${TTY} (E); ${P}logs/own-tty.log`],
  [551, "STATUS551", `${S}k3h-missing.test.ts`, 98, "NOTE551", FAULTS],
  [468, "STATUS468", `${S}k3h-missing.test.ts`, 41, "NOTE468", FAULTS],
  [479, "fixed", `${S}decisions.ts`, 118, "`review` is not offered for a ban, and the line on the screen itself is held by k3h-missing.test.ts:177.", `${P}logs/r2-sentences.log`],
  [491, "STATUS491", `${S}k3h-missing.test.ts`, 188, "NOTE491", FAULTS],
  [621, "fixed", `${S}read.ts`, 324, "The total comes with the rows, also when there are none (FROM tot LEFT JOIN chosen).", `${RACES} (lists); ${P}logs/own-races.log`],
  [676, "fixed", `${S}menu.ts`, 140, "Both go through track(), both menus begin with `idle`. Real terminal: Ctrl-C (raw byte) and SIGTERM while the closing waits: closed, 0 codes, \"The old account is closed. No code was made. Make one from Somebody lost their phone with the same handle.\"; a refused ban, then a closing, then Ctrl-C: \"The last decision was done.\". What is left is the wait of the code itself (F-T-053-692) and the next failed reading (F-T-053-691).", `${TTY} (A to I); ${P}logs/own-tty.log; ${P}c2/cuts.probe.test.ts; ${P}logs/c2-old.log`],
  [677, "fixed", `${S}read.ts`, 266, "One `list` line for each look-up in its transaction, also when nobody is found; without the line nothing is shown.", `${TRUTH} (no log line, no answer); ${P}logs/own-truth.log (NO LOG)`],
  [678, "fixed", `${S}menu.ts`, 111, "The screen of a closed account has the handle, since when, when closed, the warning, what comes back and the word `code`. That the word on WHO closed it is wrong is F-T-053-690.", `${P}logs/c2-old.log; ${TRUTH} (part 1)`],
  [679, "fixed", `${S}menu.ts`, 48, "The sentence on blocks and the word `new` are there; y, Yes, n and NO are taken.", `${P}logs/c2-old.log; ${RACES} (wrong words)`],
  [680, "fixed", `${S}menu.ts`, 105, "A newer account that is suspended or banned is named as that.", `${TRUTH} (a suspended or banned person); ${P}logs/own-truth.log (BARRED)`],
  [681, "fixed", `${S}menu.ts`, 145, "The three sentences it named say the way on. Others of the kind: F-T-053-695.", `${P}logs/c2-old.log, own-truth.log`],
  [682, "STATUS682", `${S}k3i-missing.test.ts`, 46, "NOTE682", FAULTS],
  [683, "fixed", "projects/yaarian/services/backend/README.md", 424, "Codes and closing are described, with what to do after an unknown closing; the column has its right name.", "Read beside migrations/039_linked_invitations.sql"],
  [684, "fixed", `${S}read.ts`, 257, "A strict shape, the handle is `Theirs`, and read-shape.test.ts asks it.", "Read; src/staff/read-shape.test.ts green"],
  [685, "fixed", `${S}menu.ts`, 91, "With the setting off the linked code is refused before a handle is asked, and the screen says why. main.ts gives the setting.", `${TRUTH} (setting off); ${P}logs/own-truth.log (OFF)`],
  [601, "fixed", `${S}codes.test.ts`, 267, "All three waits end with an error when nobody waited.", "Read"],
  [602, "fixed", `${S}k3c1b.test.ts`, 249, "The wake-up has to come within the turn of the loop minus 500 ms. NOTE602", FAULTS],
  [603, "fixed", `${S}codes.ts`, 62, "Both by lock_seq. NOTE603", FAULTS],
  [604, "fixed", "projects/yaarian/services/backend/README.md", 68, "Linked codes, the right column and the order of the rollout are in.", "Read"],
  [661, "fixed", "projects/yaarian/services/backend/src/auth/replace.ts", 183, "A phone that lost the race to its own second code is looked at again and never reads \"handle taken\". NOTE661", `${RACES} (two codes at once); ${FAULTS}`],
  [662, "fixed", `${S}codes.ts`, 101, "A closing says `decided` in its transaction. NOTE662", FAULTS],
];

export const NEW_055 = [
  [320, "MINOR", "new", `${S}decisions.ts`, 171, "A bio is not emptied because a newer account has the same text, and the screen says \"Now the bio has other text.\"",
    "[ordinary mistake] The person registers anew with the same bio between the question and `empty`. Nothing is emptied, which is right (182). But the screen says: \"It changed meanwhile. Nothing was done. The decision is about the newer account of the person. Now the bio has other text.\" The last sentence is untrue (it is the same text) and the one before it too (no decision was taken on anybody). The report drawn above it shows the same bio and \"This person has a newer account.\", so the reader can see what is so, and the next `e` names the newer account. Rare. stateLine compares nothing: whatever is not empty is \"other text\".",
    `${TRUTH} (another account of the same phone with the same text); ${P}logs/own-truth.log (EMPTY REFUSED)`],
];
if (left055.length > 0) NEW_055.push([321, "MINOR", "new", `${S}k3j-missing.test.ts`, 38, `${left055.length} of my own faults in the lines of K3j turn no test red`,
  `[ordinary mistake] Planted one by one, proven loaded, green against every test of the staff command that can load the file: ${left055.join(", ")}. GREENWORDS`, FAULTS]);

export const OLD_055 = [
  [181, "fixed", `${S}read.ts`, 72, "Bio, state and deletion come from one statement (standing), and are read anew before the question. Deleted between the report and `e`, and between `e` and the word: the present bio is not printed, the answer is \"The person no longer has an account.\".", `${P}s55/b.probe.test.ts, ${P}r2/bio.probe.test.ts; ${P}logs/s55-b.log, r2-bio.log`],
  [182, "fixed", `${S}decide.ts`, 216, "Bound to the account that the question named: another account of the phone is refused, with the same text too. A newer account that was shown and named can be emptied. What the refusal says is F-T-055-320.", `${TRUTH} (another account of the same phone with the same text); ${P}logs/own-truth.log`],
  [183, "fixed", `${S}decisions.ts`, 140, "In a narrow window `e` is not offered, and a window made narrow at the question refuses the word. One way is left, by Ctrl-Z, a narrower window and `fg`; it is the same line for every decision and stands as F-T-053-465.", `${P}logs/s55-b.log, own-tty-fg.log`],
  [184, "STATUS184", `${S}k3j-missing.test.ts`, 55, "NOTE184", FAULTS],
  [171, "fixed", `${S}decisions.ts`, 168, "A person who is suspended and then deletes is named as without an account. The other untrue \"other text\" is F-T-055-320.", `${P}logs/r2-bio.log`],
  [172, "fixed", `${S}decisions.ts`, 329, "The question names the living account, its handle and that it is a newer one, from the same reading as the bio.", `${TRUTH} (another account with the same text between the report and e)`],
  [173, "STATUS173", `${S}k3j-missing.test.ts`, 67, "NOTE173", FAULTS],
  [82, "STATUS82", "projects/yaarian/services/backend/src/bio-opener-missing.test.ts", 38, "NOTE82", FAULTS],
  [81, "fixed", "projects/yaarian/services/backend/README.md", 432, "The sentence stands.", "Read"],
  [126, "fixed", "projects/yaarian/services/backend/README.md", 432, "The sentence stands.", "Read"],
];

export const VERDICT_053 = "VERDICT053";
export const VERDICT_055 = "VERDICT055";
