# T-052 E6 revision 3 delta check

FAIL on F-T-052-426. No new gating findings. F1 through F7 can proceed. Correct T4 before deleting friendships.

## Reproduction

Run from the detached worktree root at d4c1ef37 with existing dependencies and no database of this name. The probe uses the joined migrations plus the 041 SQL from 01803ec2. The latter commit on its own lacks parts of the joined backend. Staff bio changes at that commit were inspected separately. The tsconfig resolves shared from source because the existing dist lacked FriendshipOpener. The first CLI sandbox and stale export failures were before database work.

    NODE_ENV=test projects/yaarian/node_modules/.bin/tsx --tsconfig data/astra-e6r3/tsconfig.json data/astra-e6r3/check.mts

Observed in one process using synthetic rows on 127.0.0.1

    trigger transitions passed
    staff evidence after message removal passed
    before you_know_them
    after shown third question false

The initial DROP timed out at 15 seconds. The saved probe allows 120 seconds for cleanup. Ran the following separately and verified database absent.

    NODE_ENV=test projects/yaarian/node_modules/.bin/tsx --tsconfig data/astra-e6r3/tsconfig.json data/astra-e6r3/drop.mts

## F-T-052-426

[missing context] The new fallback depends on wall-clock overlap. Migration 023 timestamps creation with now(), auth/close-account.ts:123 timestamps closure with clock_timestamp(). On the real staff reader, A and D were friends, S reported D, and a clock correction put D's close before A's registration. Before S6 the result was you_know_them. After S6 it was shown and the proposed fallback evaluated false. Both starts were known. This loses the required pre-open warning in the first test. Ask whenever either side of any relevant comparison has erased history and the existing question did not fire. Never use incoming blocks. See check.mts:55–74.

Specifically, relative to the final observation, D and S registered 710 hours ago, A 700 hours ago. Friendship and report 699 hours ago. The database clock then stepped back three hours and one hour later D closed, dated 701 hours ago. No individual account has negative lifetime. At observation D has passed the 672-hour work threshold and the report is still retained. This can happen with a much smaller step if registration and closure are closer together. The probe seeds these dates without changing any clock. It models the profile flag and deletion of the relevant rows, then calls the actual unconfirmed readReport twice across the removal. The overlap check is simulated SQL, since T4 does not exist yet. staff/report.ts lines 91–116 expand both lines and check before opening. Repeat for reader history, reporter history, target history, linked replacements, declineReport and a preserved report. Prove that incoming blocks never change the question.

## Other schedules from code and design, not executed

### F-T-052-476

[ordinary mistake] Suspend D at hour 0. At 49 L receives 404, then blocks D. safety/routes.ts:49–58 accepts an inactive target and sets removed_at. At 50 staff/decide.ts:195–197 lifts D to active, clearing barred_at. With line at hour 2 the same report now gets 204 despite the continuing block. The design acknowledges the result. D-523 allows inference after a lift, but its example restores the friendship. Pin this distinct behavior in F7 and confirm the intended limit. No erased message returns.

### F-T-052-477

[ordinary mistake] Pause F3 after its opener update before commit on a deleted pair. POST /v1/blocks by L reaches safety/routes.ts:54–57 because D exists and removed_at is null. Its UPDATE waits for F3. After a prior block removed_at is non-null, so the same UPDATE skips the row. This is a narrow timing difference, not proof of a reliable signal. Keep the transaction bounded through commit and test both paths.

### F-T-052-478

[ordinary mistake] A correct end at hour 0, normal ticks to hour 26, then a 23-hour forward jump advances the line to hour 1 without the 24-hour stop. A message can disappear at real hour 26 even though its end timestamp was correct. The two SQL decisions still agree. Document the dependence on database time and test both sides of the jump threshold.

### F-T-052-479

[ordinary mistake] Applying T1 to every pair route literally would contradict F2, person reporting and blocking at safety/routes.ts:32–58,82–106. Keep these paths available and apply T2's own deadline to call history. Test at 47 and 49 hours.

### F-T-052-480

[ordinary mistake] The unconditional call deadline in the receipt differs from line 151. A retained call can also survive as four report facts under line 96. Make the short answer and shared deletion comment agree with the pre-delete notice.

## Builder checks

- F1 should use a BEFORE row trigger assigning NEW only. This adds no SQL lock and leaves the existing status notification in 005 intact. Verify no prior bars lack a start on upgrade. The probe used actual suspend, resuspend, ban, lift, suspend and lift with a seeded 038 row. README line 414 and auth/barred.ts give no automatic expiry. Future expiry needs both active and closing branches. Include rolled back transitions, staff closure and same-phone replacement. Never lose asked_at when closeRow later adds closed_at. Do not move a bar to the successor.
- Store the line as one non-null singleton. Initialize under an explicit first-start rule. Serialize the guard and maximum in the database, including go-on, using one database clock sample. No cache on restart. Test concurrent ticks in reverse commit order, missing row, equality and one microsecond across cutoff, stop and restart, backward and forward jumps and both switches off and chats. A guarded operation must not run on a missing cutoff.
- F2 should keep the shared keys and test the cutoff in the statement that returns evidence. Commit a report whose read preceded the tick after the last message has gone. Refuse a fresh read and retain the original text and exact sent_at. Backfill both fields together and reject missing evidence. Migration 025 permits a null pair. No staff message lookup relies on the FK. The probe exercised the real reader after deleting the message.
- F3 should select permanent ends only. In chat.ts:51–57 and friends.ts:106–125 a shared pair and account check protects insertion. friends.ts:251–286 checks under membership keys before inserting a new opener. consent/off.ts and consent/routes.ts recheck before writes. Status changes take the account key exclusively and a block takes the pair exclusively. No route found adding content to a permanently ended pair. Test final count with two workers, interrupted batches and a concurrent counter-block. Test no events, request list counts, original fixed question still visible as a request, delayed warm-up and ordinary lift. The first stage does not remove the profile or requests used for replacement. Check F4 clears only receipt fields and handles linked and withdrawn codes.
- Use permanent ends for S4 and S5 even though line 81 says ended. Destroying owners on suspension would break a lifted friendship (consent/ordering.ts loadOrderedConsent). Test an era bump as consent/era.ts:86 updates generations even on retained rows. S2 must handle terms_version NOT NULL in 001. Preserve used before clearing profile or deleting requests. Wire T2 after S2, backfill existing call reports before S5, test T3 on late webhook and sweep. Split cross-critical work as needed. Gate all on S7 including the backlog accumulated through day 27. Test a deletion during a bar, followed by lift and replacement, with a pending room through day 31.
- F5 should cover the no-backup notice before joining and preserve the one-tap block during calls. Coordinate shared contract changes with the orchestrator.

## Limits

Design review only. No real E6 implementation, live clock changes, concurrent servers, HTTP or WebSocket comparison, lock timing measurements, LiveKit, mobile, full suite, load or restore run. Restore notes checked only for coverage. Main checkout read only.
