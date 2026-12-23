## T-033 S3f: block and report messages side by side, and three small gaps (app only)

Stacked on S3e (`ef354c3e`). No new texts, no packages, no changes to `packages/shared` or the server.

- **561:** the Report/Block controls on chat, profile and call have a line for the block and a line for the report, block first. Starting or finishing one leaves the other. A new attempt empties the line of its own kind, so the same failure is heard again. Each line is a polite live region (Android); on iOS a changed text is announced, and only while the screen still shows that person. An empty line takes no visible room. On a call, the first failed Block is shown in the call's note but not read out; a second failure is read out by the panel.
- **601:** a refused report that an equal one, sent earlier or later, got through since is not a new success: nothing is told to the box, so a newer failure is kept. If it answers the panel's latest report and the report line is empty, the person gets the usual "Thanks" and the form closes. `block.applied` works as before.
- **602:** "Try again" sends what the box holds and replaces only that very request (`started(request, { replacesOlder: false })`). Only a new report from the panel replaces an older one with another reason.
- **683:** a test that a report without a message stays beside one with a message.
- **562:** registration and the catalog load wait at most 10 seconds for the body of a 401, then fail like a lost connection. Nothing is asked of the server.

No test from before this slice was changed. New tests: `__tests__/t033-s3f-two-lines.test.ts`, `__tests__/t033-s3f-public-401.test.ts`.

Two tests of this slice changed, because a new attempt now empties its line:
- "starting a report or a block leaves the other line": old rule, a second Block left the first failure on its line until the answer; new rule, the line is empty until the answer. The other line is still untouched, and the clearing by success is still checked.
- "iOS announcements": old rule, the same failure from a new attempt was not announced; new rule, it is. A line that two answers leave unchanged is still read once.

Open: the failed-request box has no iOS announcement. No device check with VoiceOver or TalkBack, in particular that Android still reads the first text of a line that was empty (it is 1x1 and out of the layout until then).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
