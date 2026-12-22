# PR #169: corrected questions for the human (Opus review at 7994c13)

Do not send the three questions in section 9 as written. Send the three below. The old question 2 is dropped, and the old
question 1 is split into questions 1 and 2.

## Question 1. Which design should the phone app use to keep the "Calls with this friend" switch in step with the server?

Background: the server now decides the order of consent changes (version 3). Two older app PRs, #94 and #95, were written
for version 2 and paused after three review rounds. The plan you accepted on 20 December (D-143) was to rework those two PRs.
Users cannot reach the switch today.
- (a) RECOMMENDED: write one new, simpler component for version 3, reuse the parts of #95 that held up, and close #94 and #95
  (branches kept). This changes the accepted plan. It avoids the split between classes where most review findings occurred.
- (b) Keep the accepted plan: rework #95 and #94 for version 3. It reuses more code, but keeps that split.
- (c) A smaller version of (a) that re-reads the server after each live update. An update takes about 4 seconds to show
  instead of about 2. It saves little code and needs a change to your test decision D-111.

## Question 2. When may work on the paused app code start again?

Background: D-143 paused the app work until you say otherwise. The switch must stay hidden until T-029 (which stops a friend's
hidden change from affecting your requests) is finished. That rule stays in every option.
- (a) RECOMMENDED: start now, but only on code that no screen uses. Showing the switch needs a separate yes from you, after
  T-029, the fix for F-T-030-1901 and the server's move to version 3 are done.
- (b) Wait until T-029 is finished, then start. Less risk of rework, but later.

## Question 3. If the app is closed before a change to the switch reaches the server, what should happen at the next start?

Background: until a turn-off reaches the server, the server still allows that friend's calls. In this milestone an account is
signed in on one phone only, so another phone cannot conflict (decided in D-142).
- (a) RECOMMENDED: send an unfinished turn-off again as soon as the app starts. Do not resend an unfinished turn-on: show the
  server's value and ask the user to tap again. A turn-on may be lost, but the app never sends an old one by itself. This
  narrows the accepted plan, which resends both.
- (b) Resend both. Nothing has to be tapped again, but calls may be turned on by a tap from days ago.
- (c) Resend neither. Simplest, but a turn-off can be lost and calls stay allowed.
In every option a turn-off can still be lost if the user signs out, the session ends or the phone cannot store it.

## Old question 2 (test files): drop it, the orchestrator decides

D-111 needs a new decision only if a test outside its list must change, and the recommended option changes no existing test.
Retrying an unknown write until it is settled was accepted with the #106 baseline (D-143). Record the choice in the ledger.

## Before question 3 is sent

Option (a) is only true once the design is corrected for F-T-028-2101 (store the turn-off when it is tapped), 2104 (resend at
app start, not when the chat is opened) and 2105 (sign-out).

---

# Claims checked

| Claim | Used by | Result |
|---|---|---|
| D-143: #94 and #95 stay paused until the human says otherwise | Q1 | True |
| D-143 also makes #106 at 1f06999 the baseline, whose 11.5 items 2-3 rework #95 and #94 | Q1 | True, but missing from Q1 |
| "Nothing else uses RevisionResource"; `Resource` has one caller | Q1 | True for the class (`consentSync.ts:6`); `defaultSchedule` from the same file has two more importers |
| `Resource` has 15 `protected` fields on #95/#94 | Q1 | Not confirmed: a pattern count gives 14 |
| About 580 non-test lines for Option B | Q1 | Not checkable (estimate) |
| #94 predates the `calls/` code in `SignedInApp.tsx:73-98,130` | Q1 | Lines true; the merge conflict itself was not tried |
| D-111: an uncontested event waits for one POST and no GET | Q1(c) | True (addendum line 337) |
| 4 s minimum for a confirmed read (`v3.ts:49-60`) | Q1(c) | True |
| Polling makes PUTs fail with 409 | Q1(c) | False: only older receipts conflict |
| Polling "burns" 60 confirms a minute (`limits.ts:6`) | Q1(c) | Limit true, effect overstated (2 a minute at one poll per 30 s) |
| A request holds 1 of 2 `DB_VIEWER_SLOTS` (`config.ts:41`) | Q1(c) | True, and equally true for the recommended option |
| `CONSENT_V3_ENABLED` is off and refused outside dev/test (`config.ts:67,97`) | Q1 | True |
| T-029 gap: `friends.ts:70`, `routes.ts:77,103,147` | Q1 | True in substance; 103 and 147 are 101 and 145. #164 (S5b) is still open |
| D-111's list did not retry ambiguous PUTs | Q2 | True (addendum lines 226, 331-333) |
| #106 R6 and R10: checking stays on and the write is retried | Q2 | True, accepted by D-143 |
| v3 OFF never checks `base` (`ordering.ts:94,103`) | Q3 | True; the lines are 96 and 107 |
| An old OFF can override another device's newer ON | Q3 | True on the server, impossible in M1 (one session per account) |
| 1982 / D-137 is open | Q3 | False: answered by D-142 (a) |
| #106 R14 resumes the exact retry from an intact journal | Q3(b) | True |
| Q3(a): an app kill or offline drop never loses a revoke | Q3 | False (2101, 2104, 2105) |
| D-093, D-104, D-106, D-116, D-126, D-136, D-180, D-182 as cited | design | True where checked; D-184 and D-195 refine D-182 and W5 and are not cited |

# Schedules walked through the rule

| Schedule | Final server value | Shown value | Wrong write or gap |
|---|---|---|---|
| Lost reply, then retry | The tapped value | The OLD value with "checking" until a confirmed read | No wrong write; `duplicate` is undefined (2102) |
| Late reply after a newer tap | The newer tap | The newer tap | None: the sequence number refuses the older write |
| Two devices of one account | OFF wins over an ON that had not seen it; a late OFF also undoes a newer ON | Follows after the event or resync | Not reachable in M1; accepted in D-142 |
| OFF tapped while ON is in flight | OFF, if the app stays alive | OFF | Killed in that window: server ON, OFF lost (2101) |
| Killed with an unfinished OFF, restarted offline for a day | ON until the OFF is sent | OFF with "checking" once the chat is opened | After reconnecting, nothing is sent until the chat is opened (2104) |
| Era change | OFF (reset) | OFF | None over REST; a live event with a higher era is undefined (2115) |
| Sign-out during a write | The in-flight value, then the queued tap if the first reply is prompt | None | An OFF waiting to retry, or behind a hung PUT, is dropped (2105) |
| Listener calls block or destroy | Unchanged | Call button withdrawn at once | None on paper; no code to run |

**Safety direction.** The app can show OFF while the server is ON: before the first confirmed read, without "checking" (2103);
after a lost reply to an ON, with "checking" (2102); and while an OFF is still being sent, with "checking", which is unavoidable
but should be worded for the user. An unwanted ON is resent only under option (b) of question 3.

**Privacy.** Nothing shown, stored or timed was found that reveals the friend's toggle, given T-029. The journal shows which
friendships the user changed, how often, and an unfinished ON or OFF.

**Numbers.** 62 s receipt memory: safe, since a confirm must arrive less than 58 s after the seal. 10 s abort: longer than the
2 s hold, fine. 5 s sign-out drain: enough for two prompt replies (4 s plus network time), not for a hung first one. Storage: 154
bytes per idle entry, 243 pending, 1,601 for an index of 50.
