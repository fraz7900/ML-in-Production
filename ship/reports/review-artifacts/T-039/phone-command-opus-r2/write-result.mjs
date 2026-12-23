import { writeFileSync } from "node:fs";
const S = "projects/yaarian/scripts/";
const R = "data/phone-command-opus-r2/";
const old = (n, file, line, title, evidence, severity = "MAJOR") => ({
  id: `F-T-039-${n}`, severity, class: "new", status: "fixed", file: S + file, line, title, evidence: `[ordinary mistake] ${evidence}`,
  test: `${R}checks.mjs check ${n}: PASS at 65d3780e`, decision: null,
});
const fresh = (n, cls, file, line, title, evidence, test) => ({
  id: `F-T-039-${n}`, severity: "MINOR", class: cls, status: "open", file: S + file, line, title, evidence, test, decision: null,
});
const findings = [
  fresh(1161, "new", "phone-test-phones.ts", 268, "Step 6 says done when Android did not open the app",
    "[ordinary mistake] On Android 14, am start returns 0 also when nothing was started: START_INTENT_NOT_RESOLVED only prints 'Error: Activity not started, unable to resolve ...' on stderr (ActivityManagerShellCommand.runStartActivity, android14-release). prepareAppOnPhone looks at the exit code only, so step 6 prints done and step 7 waits for Ctrl-C. It needs an installed app that does not know the exp+yaarian link: another build of the same package (the app is installed only if missing), or, as pm list packages asks for all users on Android 14 (defaultUserId = USER_ALL), an app that only a second profile has. No double answers with exit 0 and an Error line. MINOR: the intended APK has the link, the person sees that nothing opens, and Ctrl-C cleans up. Repair: treat a line that starts with 'Error' in the answer of am start as a failure, and say that another build may be installed. Android 12, 13, 15 and 16 were not read.",
    `${R}probes.mjs P1`),
  fresh(1162, "new", "phone-test-phones.ts", 259, "An install that takes longer than 60 s is called a refusal",
    "[missing context] Every adb call ends after ADB_CALL_TIMEOUT_MS = 60 s (phone-call-test.ts:50), the install too. The debug APK has 227,222,262 bytes, so transfer (about 3.8 MB/s at least), check and any question on the phone's screen must fit in 60 s over usbipd. After that adb is ended and the person reads 'App install refused on phone 1. Check the APK and ABI.', which is the wrong cause. The real speed was not measured. Repair: a longer limit for install, its own sentence for a time-out, and a line before the install that it can take minutes and that the phone may ask.",
    `${R}probes.mjs P2 (limit shortened to 0.7 s)`),
  fresh(1163, "regression", "phone-test-steps.ts", 66, "A port clean-up that outlives its limit writes an old note over a later one",
    "[ordinary mistake] Since the fix pass each port clean-up is two adb calls of up to 60 s each (list, remove) under one limit of 75 s, and ends with saveNote(). If both together take longer, the port is reported as left over although it is then removed, and the late saveNote() writes the note of the ended run after the guard was released. In the probe it replaces the note of a later run, which then has no record for --stop. MINOR: it needs an adb that takes more than 75 s for two short calls yet answers, and a --stop and a new start in the meantime. Repair: no saveNote() after the stack has finished, or a limit that covers both calls.",
    `${R}probes.mjs P5 (times scaled 1:1000)`),
  fresh(1164, "new", "phone-call-test.ts", 304, "A note that cannot be written before step 3 still lets database, backend and Metro begin",
    "[ordinary mistake] The rest of 911: onDatabasePlanned, recordProcess and step 4 ignore the answer of saveNote(). With an unwritable note from step 3 on, the database is created and backend and Metro start; only step 5 stops. The run itself then cleans up and the screen has warned. MINOR: only a crash on top leaves a database and processes that --stop does not know. Repair: throw in onDatabasePlanned when the note was not written (withBackend has created nothing yet).",
    `${R}probes.mjs P3`),
  fresh(1165, "new", "phone-call-test.ts", 245, "Ctrl-C during a look at a port of the computer still starts the backend or Metro",
    "[ordinary mistake] The rest of 905, not on the phones: after checkPort(5432), checkPort(6379) and checkPort(8081) the signal is not looked at, so the backend or Metro is still started and then stopped again. MINOR: the moment is milliseconds long and everything is cleaned up. Repair: look at the signal before runWithBackend and before startMetro.",
    `${R}probes.mjs P4`),
  old(901, "phone-test-phones.ts", 277, "The phone shell splits the launch link", "The link reaches am as one word through a real /bin/sh; the package follows as its own word. All other adb shell calls hold no character that the shell reads, except the nc line, which is meant for it."),
  old(902, "phone-test-steps.ts", 73, "Ordinary cleanup deletes a replacement reverse mapping", "The present target is compared before removing. Also tried in --stop (probes.mjs P7) and with a stand-in adb program (proc.mjs A): foreign mappings stay."),
  old(903, "phone-call-test.ts", 78, "A delayed second --stop closes the next run's note", "One guard for run and --stop. Tried with real processes (proc.mjs A): --stop beside a run, SIGKILL of the run, two --stop at once: one works, one says so and changes nothing."),
  old(904, "phone-test-stop.ts", 156, "Retrying a database failure repeats finished phone work", "Each phone item leaves the note when done. A phone pulled out during the test and plugged in again was tried too (probes.mjs P6)."),
  old(905, "phone-test-steps.ts", 26, "Ctrl-C during the first install still installs on the second phone", "Tried with two real SIGINT during an install (proc.mjs B): after it only clean-up, no launch and no second install. In the reviewer's check the setup had to answer pm with an empty list instead of an error, since an error now stops the step (906). A small rest on the computer's side: 1165."),
  old(906, "phone-test-phones.ts", 252, "A failed package lookup is treated as permission to install", "Installs only after a good answer without our line. The output format was compared with PackageManagerShellCommand (android14-release)."),
  old(907, "phone-test-stop.ts", 253, "An untracked live backend does not prevent database deletion", "The database stays; once that process is gone a second --stop drops it (probes.mjs P8)."),
  old(908, "phone-test-phones.ts", 191, "The port conflict check rejects free ports", "Only the phone's side counts; the row format was compared with adb_listeners.cpp format_listeners. The advice names no serial."),
  old(909, "phone-test-phones.ts", 118, "Slow USB checks falsely reject a synchronized phone", "The clock is compared around its own question; a slow answer is said as slow."),
  old(910, "phone-call-test-messages.ts", 80, "Metro startup failure prints the home path", "The screen says data/phone-test-metro.log."),
  old(911, "phone-test-steps.ts", 82, "A failed recovery note write still allows new mappings", "No mapping and no app start without a written note. The rest, before step 5, is 1164."),
  old(912, "phone-test-stop.ts", 52, "An unreadable tracked PID is reported gone", "Unknown is a state of its own: no signal, database and note stay."),
  old(913, "phone-test-phones.ts", 241, "A missing phone-side curl gives no way forward", "Falls back to toybox nc with its own sentence. -w and -W exist in toybox netcat of android12-release; not tried on a phone.", "MINOR"),
];
const summary = "PASS at 65d3780ea2ed2c32e43e86367d606cf28a29d82e. 901 to 913 are fixed; 5 new MINOR (1161 to 1165), no BLOCKER or MAJOR. Run: the 13 checks of round 1 (setup of 905 adapted), own probes with stand-ins, real processes with a stand-in adb program and real signals, 84 script tests green, scripts type check clean. Read for comparison: am start, pm list packages (Android 14), toybox nc (Android 12), adb reverse --list. Not verified: real phones, adb, Docker, Metro, LiveKit, usbipd; the speed of the install; am and pm on other Android versions than 14 (dcg 034719 ended that step); a sample of breakages of my own; lint, jest and scripts/check.sh; closed terminal and restart of the computer.";
writeFileSync(new URL("../phone-command-opus-r2.json", import.meta.url), `${JSON.stringify({ summary, findings }, null, 2)}\n`);
console.log(findings.length, "findings written");
