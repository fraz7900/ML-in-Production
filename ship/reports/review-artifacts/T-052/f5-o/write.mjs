// Review only: writes t048, t052 and t054.json (t055.json was written by hand).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const APP = "projects/yaarian/apps/mobile/";
const SRC = `${APP}src/`;
const T = `${APP}__tests__/f5App.test.ts`;
const lineOf = (file, part) => {
  const at = readFileSync(path.resolve(here, "../..", file), "utf8").split("\n").findIndex((l) => l.includes(part));
  if (at < 0) throw new Error(`not found: ${part} in ${file}`);
  return at + 1;
};
const f = (id, severity, cls, status, file, part, title, evidence, test) => ({ id, severity, class: cls, status, file, line: lineOf(file, part), title, evidence, test, decision: null });
const LIMITS = "Not verified: a phone, a real screen reader, a live backend, the full app run (the orchestrator's).";
const write = (name, summary, findings) => writeFileSync(path.join(here, name), `${JSON.stringify({ summary: `${summary} ${LIMITS}`, findings }, null, 1)}\n`);
const OUT = `${SRC}viewmodel/safetyOutbox.ts`, SIGNED = `${SRC}SignedInApp.tsx`, PANEL = `${SRC}ui/ReportPanel.tsx`, PROFILE = `${SRC}screens/ProfileScreen.tsx`;

write("t048.json", "PASS. F5, 652270b8..2763e844, fresh independent Opus (O). 579 and 710 are repaired. Nothing is open above MINOR.", [
  f("F-T-048-579", "MAJOR", "new", "fixed", OUT, "giveUpDraft", "Closing a form whose words were erased empties the same words typed elsewhere about that person",
    "[ordinary mistake] Repaired. Astra's q/empty.test.ts is green unchanged for chat and profile. 6000 random orders of typing, erasing, typing again, sending, refusing and closing on the real box (4106 Closes) agree with a model that knows each draft: no words lost, none kept where they were closed, none sent for another message. The old probe that calls draftShownAt with two arguments stays red; no product line calls it so.",
    "data/f5-o/oldS/q/empty.test.ts; data/f5-o/p_drafts.test.ts; data/f5-o/log-old1.txt, log-drafts.txt"),
  f("F-T-048-710", "MINOR", "regression", "fixed", SIGNED, "if (thanksShown.current && outbox.hasOpenForm())", "A thanks that was already said is said again each time a later report form closes",
    "[ordinary mistake] Repaired. The old R1 now counts 1,0,0,0. 40 random orders of two profiles, forms opened and closed, Back, sending and late answers: each late thanks is drawn in one stretch and announced once on iOS, also a second one.",
    "data/f5-o/oldS/q/once.test.ts; data/f5-o/oldO; data/f5-o/p_last.test.ts, R2; data/f5-o/p_more.test.ts, M5"),
  f("F-T-048-730", "MINOR", "new", "open", PANEL, "export function LateReportThanks", "A late thanks that arrives under a cover is never said on iOS",
    "[missing context] The sign-out question lies over the app and the answer to a report comes: when the cover goes the thanks is on the screen, but it was announced 0 times and never will be, because useSpoken runs once, while covered. On Android its live line is filled while it is out of reach, so nothing changes when it can be reached. SaidError, changed in the same diff, waits for the cover (F-T-052-289). The thanks can still be read by hand; before this diff iOS said nothing either. MINOR like 289 and 690, which were of the same kind. Smallest repair: the four lines of SaidError.",
    "data/f5-o/p_thanks.test.ts, T1; data/f5-o/p_more.test.ts, M3; data/f5-o/log-probe1.txt"),
  f("F-T-048-731", "MINOR", "pre-existing", "open", SIGNED, "setReportNotice(null);", "A thanks that waits beside an open form is lost when the form is left by a tab",
    "[missing context] The first report is answered while a form about somebody else is open; the person taps 'Friends' instead of closing the form: the thanks is never drawn or said. The emptying at [tab, chatWith] is older than this diff. By Back it works.",
    "data/f5-o/p_thanks.test.ts, T2 and T3"),
  f("F-T-048-732", "MINOR", "pre-existing", "open", OUT, "if (this.draft(person).trim() === request.report.text) this.forgetDraft(person);", "Sending still compares equal words for the person's fallback text",
    "[ordinary mistake] Close now goes by the draft, sending does not: 'same' sent from one form also drops the fallback that another form with the same words had put down (718 times in 6000 orders). The other form keeps its own words, so nothing typed is lost; only outbox.draft() is empty, by which a chat or profile that is gone decides to stay open for the report. The comparison is older than this diff.",
    "data/f5-o/p_drafts.test.ts; data/f5-o/log-drafts.txt"),
  f("F-T-048-733", "MINOR", "new", "open", T, "579", "Breaks of the new tie between a place and its draft go unnoticed",
    "[ordinary mistake] Planted alone, caches off, proven loaded, green in 120 near and 653 wider tests, yet red in my model: d1 (the fallback is another object than the scoped draft), d3 and d4 (one of the two comparisons goes by equal words again, which is 579 itself), d7 (Close deletes the scoped words, so another form's words show there). Only all of it put back together (d2b) and d5 are noticed. d2 and d6 change nothing. The code is right. All five faults in the late thanks (t1 to t5) are noticed.",
    "data/f5-o/faults.js; data/f5-o/faults-near.txt, faults-wide.txt; data/f5-o/probe-p_drafts-d1.txt, -d3, -d4, -d7"),
]);

write("t052.json", "FAIL. F5, 652270b8..2763e844, fresh independent Opus (O). The sentences are word for word those of section 7, each its own element, with the server's date. One MAJOR is open: at a second visit to a friend's profile the Block question does not name the chat while the list is still loading or has failed.", [
  f("F-T-052-662", "MAJOR", "new", "open", PROFILE, "const [losesChat, setLosesChat] = useState(false);", "At the next visit to a friend's profile the Block question does not say that the chat is lost, until the list answers again",
    "[ordinary mistake] losesChat lives in the drawn profile and begins as false at every visit. Friend, first visit, list answered: the question names the chat. Back, the same profile again, the list slow or failed: the question says only 'You won't see or reach each other any more.', and the second tap blocks (one POST, 204). The chat is gone for both without the warning and without 'do that first'. Same for a request of mine and one of theirs, on iOS also not spoken. This breaks the rule of the goal: a profile whose last answered list holds an accepted request names the chat; the PR says that a pending or failed refresh keeps the warning, and its test holds that only for a profile that stays open. The app knows it at that moment: the hello is hidden from the same memory. The route is ordinary, the server's discovery lists friends too. If the list answers while the question is open, the line joins it. Smallest repair: remember 'accepted' for the sign-in beside the asked memory and begin losesChat with it. A first visit without any answered list has no warning either; that is as decided.",
    "data/f5-o/p_last.test.ts, R1 (four rows, red); data/f5-o/log-r1.txt; data/f5-o/p_more.test.ts, M7; data/f5-o/log-more.txt"),
  f("F-T-052-660", "MINOR", "new", "open", PANEL, "<BlockBack onKeep", "'If you want to report a message, do that first.' follows the open form, not the message",
    "[ordinary mistake] While message 1 is being sent, the form of message 2 loses the advice too, since reportOnWay is one for the whole sign-in. The other way round it comes back for a message that was reported: when its form was left and opened again, or another reason is picked. Straight after sending it is rightly gone. MINOR although the goal says 'while and after this message': the warning about the chat stays in every case, a repeated advice is not false, and the missing one lasts at most 30 seconds.",
    "data/f5-o/p_thanks.test.ts, T4; data/f5-o/log-probe1.txt"),
  f("F-T-052-661", "MINOR", "new", "open", PANEL, "{lines.map((line) => <Notice key={line}", "On Android the chat warning that joins an open Block question comes in a live line that is already filled",
    "[missing context] The list answers while the question is open: `shown` is already true, so the two new lines are mounted with their words. The late thanks and the question itself mount empty and are filled after, because a line that appears filled may not be read. iOS says the whole question again. By reading the code; the probe shows only that the lines come. Not measured with TalkBack. Smallest repair: let each line fill itself after mounting, like LateReportThanks.",
    "data/f5-o/p_thanks.test.ts, T5; data/f5-o/p_more.test.ts, M1"),
  f("F-T-052-663", "MINOR", "new", "open", T, "block profile warning", "Breaks of the new Block question and of the farewell go unnoticed",
    "[ordinary mistake] Planted alone, caches off, proven loaded, green in 120 near and 653 wider tests: b2 (a profile that is gone still names a chat), b4 (the advice stays while the message is being sent), b6 (the question's lines are filled at mounting on Android), b7 (the advice leaves the general form after a report), n1 (the farewell in SaidError is one element again), n3 (one empty live line instead of three). b8 (the warning is not taken back by a later list) and n5 (an error text has no line break) do no harm. b1, b3, b5, b9, n2 and n4 are noticed. The code is right.",
    "data/f5-o/faults.js; data/f5-o/faults-near.txt, faults-wide.txt"),
]);

write("t054.json", "PASS. F5, 652270b8..2763e844, fresh independent Opus (O). 73, 147 and 170 are repaired: no hello is offered twice, none is hidden for good. Nothing is open above MINOR.", [
  f("F-T-054-73", "MAJOR", "new", "fixed", PROFILE, "const askedKey = scope ?? api;", "After a sent hello or question the same person is offered a hello again at the next visit",
    "[missing context] Repaired. Astra's o/lift.test.ts is green unchanged for 'sent' and 'off', session and remount too. Its row 'held' stays red and asks for the opposite of the goal, which says that a send cut off by a suspension writes nothing. 150 random orders of 26 steps through the real app against a simulated server (taps, lost answers, 138 suspensions, lists asked before and answered after, two people): no second hello after the app was told, and at rest the hello is offered exactly when the server would take it. Sign-out with a send and a list still out, then a new sign-in: the memory is empty (M6).",
    "data/f5-o/oldS/o/lift.test.ts; data/f5-o/p_asked.test.ts, A2 and A3; data/f5-o/p_more.test.ts, M6; data/f5-o/log-old1.txt, log-asked.txt"),
  f("F-T-054-147", "MINOR", "new", "fixed", PROFILE, "const accepted = reply.items.some", "A hello is still offered to a friend whose request I accepted",
    "[ordinary mistake] Repaired in both directions, after a conflict, and at the next visit while the list loads. a12, a13 and a13b are noticed.",
    "data/f5-o/oldS/q/friends.test.ts; data/f5-o/log-old1.txt, log-landing.txt; data/f5-o/faults-near.txt"),
  f("F-T-054-170", "MINOR", "regression", "fixed", PROFILE, "if (!confirmedAsked(askedKey, profile.accountId)) setNotice", "The hello is offered again although a list has already said that the request stands",
    "[missing context] Repaired. The old N1, unchanged: not offered after the lost answer, nor at the next visit. (The old N4 is red, because it finishes a send by hand after the close; in the app signInIsCurrent stops that.)",
    "data/f5-o/oldO; data/f5-o/log-old1.txt"),
  f("F-T-054-190", "MINOR", "regression", "open", PROFILE, "if (!confirmedAsked(askedKey, profile.accountId)) setNotice", "Their request is named while mine is out, mine fails: 'They've already asked you.' is replaced by a network error with no button",
    "[missing context] confirmedAsked knows only my own requests. The list says that they asked me, my send then fails: the hello stays rightly hidden, but the profile says only 'Can't reach Yaarian. Check your connection.', and nothing points to Requests. Before this diff the failure also opened the profile again. The next list or visit heals it. Smallest repair: at a failure keep a line that a list has set.",
    "data/f5-o/p_asked.test.ts, A1; data/f5-o/log-asked.txt, log-probe1.txt"),
  f("F-T-054-191", "MINOR", "new", "open", PROFILE, "<Notice text={notice ?? SENT_REQUEST_TEXT} live />", "A friend's profile says 'You've sent a request. You'll be friends when they accept.' until the list answers",
    "[ordinary mistake] At the next visit the memory says only 'asked', and the default line is that of an open request. It is false for a friend, also when they had asked me; it stays when the list fails. For a request of mine that was accepted it was so before; for theirs it is new, in the place of the wrong hello of 147. The repair of F-T-052-662 (remember 'accepted') can heal both.",
    "data/f5-o/p_last.test.ts, R1, falseLine"),
  f("F-T-054-192", "MINOR", "new", "open", T, "73: same sign-in suspension then active", "Two breaks of the new lines at a failed send go unnoticed",
    "[ordinary mistake] Planted alone, caches off, proven loaded, green in 120 near and 653 wider tests: a11 (the error is shown although a list says that the request stands) and a7 (a failure that arrives after a suspension still writes into the memory). a1n, a3, a8, a9, a14, a16 and a22 stay green too and I found no harm from them: another line does the same, or the screen is gone by then. The other seventeen of the asked memory are noticed. The code is right.",
    "data/f5-o/faults.js; data/f5-o/faults-near.txt, faults-wide.txt; data/f5-o/probe-p_asked-a7.txt, -a11.txt"),
]);
