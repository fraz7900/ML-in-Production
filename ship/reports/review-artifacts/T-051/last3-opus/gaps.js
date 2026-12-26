// Review only: what the planted faults say about the points that are only test gaps.
const ORD = "[ordinary mistake] ";
const FIRST = "data/last3-opus/app-last-q/faults.js; log-faults.txt (53 test files of the app for each fault)";
const SECOND = "data/last3-opus/app-last-q/faults2.js; log-f2a.txt to log-f2d.txt (88 test files of the app for each fault)";
const BOTH = `${FIRST}; ${SECOND}`;
module.exports = {
  t048: "Test gaps: 629 and 642 are closed, 566 and 580 stay open in part. F-T-052-391: dead \"Close\" and \"Try again\" in the box of unsent reports are noticed by t033-s3e-safety-notice; the walk itself and a profile that is gone were not tried again.",
  line663: 101,
  text663: "Two breaks of the repair of 565 go unnoticed by the 53 test files that I ran. a4: the app hands over 0 instead of the mark, so after the first \"active\" answer EVERY real refusal is ignored and a suspended person is told only by the next question; close this one first. a3: the mark does not rise at an accepted connection. The test that should see a4 calls the controller itself with `currentAsked() + 1` (line 101), one more than the app ever sends. Wanted: one row through AppRoot in which a lifted person is suspended again and is barred by the refusal alone.",
  rows048: [
    ["F-T-048-566", "MINOR", "new", "open", "src/SignedInApp.tsx", 280, "Breaks that go unnoticed by the app's tests", ORD + "The one that was most wanted, i8 (App.tsx no longer hands on `accepted`), is noticed now by a test through the whole app. Still unnoticed: i11, the count of refusals starts anew at an opening; i12, a return no longer starts the waits anew; i13, the time of the last question survives a new sign-in. The code is right in all three.", SECOND],
    ["F-T-048-580", "MINOR", "new", "open", "__tests__/a7jReportMessage.test.ts", 84, "Breaks of the message form go unnoticed", ORD + "Still unnoticed: j5, the focus no longer goes to the title; j7, the hidden chat stays drawn beneath the form when the friend is gone; j9, a late thanks is judged by the closed form. New beside them: c3, the message form's own Back without its half second. The code is right in all four.", BOTH],
    ["F-T-048-629", "MINOR", "new", "fixed", "__tests__/a7nReportAndBlock.test.ts", 1, "Six breaks of the guards go unnoticed", ORD + "k6, k7 and k17 are noticed. k13 and k14 (`onPressIn` alone taken away) stay unnoticed because `onTouchStart` does the same work, and that one is held by tests (m18). k9 is a second lock and does no harm.", SECOND],
    ["F-T-048-642", "MINOR", "new", "fixed", "__tests__/a7n2LateRefusal.test.ts", 1, "Three breaks of the clock lines go unnoticed", ORD + "s2, s3 and s6 are each noticed by a test of their own.", SECOND],
  ],
  t052: "F-T-048-601 is fixed too: an App that throws or draws nothing is noticed. The test gaps that are left stand in 457.",
  rows052: [
    ["F-T-052-457", "MINOR", "new", "open", "__tests__/a7pAnswersAndFinger.test.ts", 182, "Breaks of the repairs go unnoticed, and the test for 416 tests nothing", ORD + "Better than before: every missing `onTouchStart`, the old rule of the practice card, and an App that throws or is empty are noticed (m14 to m19, m21, m22). Still unnoticed: f1, the refresh that was skipped is not made up. That is the whole repair of the MAJOR point 416, and its test asks for `before + 1` readings, which the tap on Browse alone gives; it must be `before + 2`. l2: the search says a failure while an older reading is out. l3: a silent refresh that fails without a list says nothing. m2, r1, r2: events and answers while the requests are being read. c1, m5, m6, m8: each check that keeps a gone chat empty. g2: a second finger starts the time anew. t4: the wish to land in the chat is never taken back. f2: a change of filter leaves `browsing` as it was. The code is right in all of them.", BOTH],
  ],
  t054: "Of the older unnoticed breaks three are noticed now (75).",
  t055: "The breaks of 116, 117 and 118 are all noticed now, and so are my own six (t1, t2, t6 to t9).",
  rows054: [
    ["F-T-054-75", "MINOR", "new", "open", "src/ui/kit.tsx", 1, "Seven faults in the repairs of the look stay unnoticed", ORD + "The two that were wanted first are noticed now (the hello above the button while the question goes out; a search result without its frame), and so is the missing fall back to the first hello. Still unnoticed: the words of the tabs three times as large, the field that jumps when it gets the focus, the heading 'Choose an intro' gone. The message field only 20 high was not planted again.", SECOND],
  ],
  rows055: [
    ["F-T-055-116", "MINOR", "new", "fixed", "__tests__/b9bFaults.test.ts", 1, "'Leave' that stays on Settings instead of going to the tab that was asked for is not noticed", ORD + "Noticed now by a test of its own.", SECOND],
    ["F-T-055-117", "MINOR", "new", "fixed", "__tests__/b9bFaults.test.ts", 1, "A button that is dead on one screen only passes the walk", ORD + "Both planted ones (the reasons where only the report is left, 'About you' at set-up) are noticed now, by tests beside the walk. The walk still counts most buttons once for all screens.", SECOND],
    ["F-T-055-118", "MINOR", "new", "fixed", "__tests__/b9bFaults.test.ts", 1, "Three wrong states that a screen reader hears are noticed by no suite", ORD + "Open said as closed, open never said, and no tab said to be chosen: all three are noticed.", SECOND],
  ],
};
