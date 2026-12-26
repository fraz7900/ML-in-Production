## Not verified

- Native rendering, scrolling and screen-reader speech on a physical phone. The small-screen checks used the app's React test harness at 320 × 568 and 200% font scale, in iOS light, iOS dark, Android light and Android dark.
- The repository-wide run, live backend erasure and independent Opus and Astra reviews.

## F5

Pushed head `2763e844858103471bc875ec55d253e3600b8046` on `agent/T-052-f5-app-sentences`. Part 1 was pushed at `05b8e120` before Part 2 began.

- T-048. Closing an emptied practice report preserves a later draft with identical words. Late report thanks are shown once, including when another report form delayed them. iOS announces under the existing cover rules. On Android, the live line starts empty and is filled after mounting.
- T-054. The same sign-in remembers a completed hello through a suspension and lift. The hold clears only sends in flight. A generation check rejects a result cut off by suspension or sign-out. A list that confirms the request wins over a failed send, and an accepted request in either direction suppresses another hello even when the viewer's own profile is absent.
- T-052. The deletion question and farewell use E6 §7. Each sentence occupies its own text element. The farewell formats the server's erase-by date in the phone's locale. The confirmed chat-loss warning appears only in an active chat or on a profile whose most recent answered list shows an accepted request. A pending or failed refresh preserves that warning and the original announcement. Existing messages can still be reported first from the message form, and the confirmation omits that advice during and after submission.

## Verification

- Before fixes, the adapted real-React reproductions had six expected failures and three passing controls. Both accepted-request tests with a null own profile also failed before the follow-up fix. The reviewer sequences were kept. Worktree-specific imports and harness calls were adapted, and diagnostic-only probes gained assertions.
- The Part 1 follow-up passed 36 tests in five suites, workspace typecheck and app-wide ESLint before commit. The original Part 1 implementation commit had two type issues corrected in that follow-up.
- The first broad run caught two compatibility regressions in the late-report notice. The speaking component moved to the already-audited report UI, and the app mounts it only for a visible notice. The existing tests stood unchanged.
- The full mobile run before the final Android live-line change passed 4,000 tests in 281 suites with 10 todos. Jest reported one worker requiring forced shutdown. `generatedConfig.test.ts` was omitted from that rerun because it shells out to `npx`, which the brief forbids. The first broad run exposed that indirect call. The installed Expo binary ran offline directly and the same generated permission and purpose-string assertions passed.
- The open Block question regression went red before the refresh fix. It showed the warning missing both during and after failure and two iOS announcements. The Android regression went red before the final live-region fill change. It found the thanks already present when the live line mounted.
- After the final live-line change, 278 focused tests in 21 suites passed. Workspace typecheck and app-wide ESLint passed before both Part 2 commits. All Jest runs were serial invocations with `--maxWorkers=2` and `--no-cache`.
- The product diff contains 130 edited lines, counting a replacement once within its diff hunk.

`SessionScope.hold` is invoked by suspension. The real AppRoot test checks the unchanged scope, rotated client, a remembered completed hello, a discarded interrupted hello, and empty memory after sign-out. `finish` is called when `ScopeOwner.ending` starts the user-requested sign-out drain. The auth controller has already entered `signingOut` and invalidated the sign-in locally at that point. Server revocation and storage clearing may still be pending. A rejection or confirmed account deletion closes the scope directly.

| Planted fault | Evidence it loaded and was reverted | Regression that failed |
|---|---|---|
| Keep the erased place associated by matching text | Marker in `fault-erased-draft.log`, source restored | Both 579 cases preserved neither the expected fallback nor, on profile, the other form's words |
| Key the memory on the rotating API client | Marker in `fault-api-memory.log`, source restored | 73 completed hello was offered again after lift |
| Leave confirmed memory in the old scope at sign-out | Marker in `fault-sign-out-memory.log`, source restored | 73 found the completed hello still stored in the old scope |
| Keep a visible thanks when opening the next form | Marker in `fault-thanks-replay.log`, source restored | Both 710 timelines replayed the notice |
| Forget the request on send failure after a confirming list | Marker in `fault-failed-send.log`, source restored | 170 offered a second hello |
| Only accept the outgoing direction | Marker in `fault-one-direction.log`, source restored | 147 offered a hello to the incoming accepted friend, with and without an own profile |
| Omit the server's date | Marker in `fault-missing-server-date.log`, source restored | All four farewell layout cases missed the server date |
| Warn someone outside the friendship | Marker in `fault-warn-non-friend.log`, source restored | The non-friend profile displayed the chat-loss warning |

## Existing test wording changes

- `deleteAccount.test.ts`, “are those of the brief, word for word”. “Your profile disappears at once, and you are signed out.” became “Your profile disappears at once and you are signed out.” The old generic erasure line (“After that we erase your profile, chats, calls and requests, and tell you by when.”) became the exact approved 3-day, 30-day and unclosed-call sentences. The approved handle and retained-account-record sentences were added. The old report sentences (“If somebody reported you, we keep that report and the message it is about for a limited time.”, “Reports you sent stay too, for a limited time.” and “A report that we must keep, such as one passed to the police, stays longer.”) became the report-copy and evidence-retention sentences in §7. The suspension sentence now precedes the irreversibility sentences, in the approved order. The farewell expectation changed from “Your account is deleted. Your profile, chats, calls and requests are erased by [date].” to “Your account is deleted.” / “Your chats are erased within 3 days, your profile, requests and calls by [date].” / “If a call was not closed properly, the record that it took place can stay longer.”
- `a7bFixes.test.ts`, “251 and 263: one stop for each sentence, and the report that is kept is named as the exception”. The expected substring “A report that we must keep” became “A report that we have to keep as evidence”. The expected farewell prefix “Your account is deleted. Your profile, chats, calls and requests are erased by ” became “Your account is deleted.” / “Your chats are erased within 3 days, your profile, requests and calls by ”.

The remaining copy audit is in `data/f5/copy-audit.md`.
