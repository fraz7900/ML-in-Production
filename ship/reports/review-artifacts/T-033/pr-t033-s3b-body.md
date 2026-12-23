fix(mobile): T-033 S3b, a sleeping or offline phone does not lose its sign-in

stacked on #200 (825d2610); merge after it

## What changes
**When the sign-in is renewed** (D-330, D-335, D-339)
- At every start, and on a trigger when fewer than **29** days are left (was 20), so about once a day of use (383).
- Only a **success** holds the next attempt for one hour. Everything else (no answer, a time-out, any 4xx or 5xx, an unreadable reply) holds it for **15 seconds** (381, 382).
- After anything but a success the app checks again by itself 16 seconds later: one pending check, cancelled by a new attempt, a sign-out, a rejected session or a new session.
- A wait is over when the elapsed clock **or** the phone's date says so (302). A date set back cannot block for good (361).
- The app also tries when its event socket opens (363). A trigger during an attempt is checked once when it ends (364).
- One attempt at a time; in an outage at most four a minute.

**What ends the session** (384, D-339)
- A renewal ends it only on a 401 whose body is our server's own error (`unauthorized`). Any other 401, or one whose body does not end within 10 seconds, counts as no useful answer. **This takes back F-T-033-301 on purpose.** All other requests are unchanged.

**The old copy of the app** (D-338: Android "back", then open again, in the same process)
- The unmount stops the old controller: no pending check, no trigger, and a restore, renewal or registration under way changes nothing in memory or storage. A new `load()` makes it usable again.
- One `SessionStore` for the running app instead of one per mount.
- The unmount also closes the session scope (it holds the call runtime). A sign-out under way is left to finish.

**Other**
- 304, 365: a subscriber that throws on the `loading` view makes `load()` reject, and the app shows the storage error screen with "Try again".
- 321: `docs/call-lifecycle.md` says the sign-out is sent after the calls have ended or after five seconds, whichever comes first.
- 303, 305, 306, 341, 385: tests only.

## Limits
- 403 (not green): on iOS, as the review describes it, timers follow the date. If the date was hours ahead at a failed attempt and is corrected, the pending check comes that much later, and a trigger within 15 seconds of the attempt is ignored. The next later return or socket opening renews. Not verified on a phone.
- A phone whose date is more than a day wrong renews once an hour while it is used (ahead: new with the 29 days; behind: as before).
- Any other request still ends the session on any 401, a proxy's too (own slice later).
- A 401 of our server that carries any further field does not count for the renewal; the session then ends on the next other request.
- A registration that the server answers after the unmount is dropped: that account stays unused and its handle may be taken.
- The old copy's event socket is closed by its screen's effect clean-up. None of the remount behaviour was tried on a device.
- Nothing runs while the app is closed, and in the background the check may come late.

## Existing assertions and replies changed, because of D-339
- r4 probe P1 (a 401 whose body never ends) and S3b Opus r1 W1 (a proxy's 401 on the renewal) now expect the sign-in to be **kept**.
- r4 probe P7: renewal counts over 120 days go from 11–13 to 61–97. Every case is still kept.
- The limit 20 days becomes 29: test S4 in `pr200-proofs.test.ts` and "renews once at start…" in `sessionRenewSignOut.test.ts`.
- Tests of the hour that answered 429 now answer with a success that leaves the sign-in due, assertions unchanged: test 245, `sessionRenewCooldown.test.ts`, `pr200-approot.test.ts`, "sends once for two simultaneous triggers", and the 361, 363 and 364 tests.
- Test 281: its late 401 now has our server's body, so that it still proves something.
- `sessionRenewRetry`, `sessionRenewCheck`, `sessionRenewOnline` (this slice's own tests): the new waits and counts; "25 days left, no repeats" is now "30 days left".

## Reviewers' tests
- r4 probe P2 to P5, r4 gaps, r5 (43 sign-out tests): unchanged. P6 (no `performance` global) is not taken over: it failed at 825d2610 too and no finding names it.
- S3b Opus r2: taken over. Changed: the outage bound 61 becomes 241 (four a minute); in the first guard test A's late answer is a success (a late 429 can no longer hold an hour, so it would prove nothing); two unused names removed.
- Astra (stopped review): 401 (three cases) and 410 taken over, types changed for lint. Of the others, 407, 409 and both controls pass unchanged but were not taken over. 402, 406 and 408 assert what D-339 replaces; 404 asserts the old fault (now renewed); 405 is a phone 21 days behind, which now renews hourly; 403 is the limit above.

## Review rounds
- Fresh Opus at 6b15c4a3: PASS; 361 to 365 (MINOR), fixed.
- Fresh Opus at 90e52064: PASS; 381 to 385 (MINOR), fixed here.
- Astra at 90e52064: cut off by its provider without a verdict; its test showed the old-copy fault (D-338, counted as MAJOR), fixed here.
- 9ff34574 is not reviewed yet.

## Checks at 9ff34574
- Mobile Jest: 139 suites, 1792 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- 24 guards and rules of this pass were removed one at a time; each removal made tests fail.
- Nothing was run on a phone.

## Size
About 2100 changed lines, about 180 of them in app code and docs; the rest is tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


## Corrections before the merge (orchestrator)
- Head 9ff34574: fresh Opus PASS and fresh Astra PASS.
- The cause named here and in the code comments, Android "back", is too narrow: Expo's template sends the app to the background on "back" and keeps the screen. The screen can still be built again in the same running app (for example when Android takes the activity down); how often was not measured (F-T-033-423).
- The full consequence of a registration that is answered while no screen is there: the answer is dropped, the server has the account, and because it allows one account for each installed app, this phone cannot register again (F-T-033-421, 443). The next slice, S3c, closes it by keeping one owner of the sign-in for the whole running app. S3b and S3c go to testers only together.
- At most four attempts a minute and never two at once hold within one screen, not across rebuilt ones (F-T-033-424, 441); also S3c.
- A visit that is online for less than about 15 to 25 seconds after an offline start can still pass without a renewal (F-T-033-446).
