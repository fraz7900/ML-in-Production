## T-033 S3f: block and report messages side by side, and small gaps (app only)

Stacked on S3e (`ef354c3e`). No new texts, no packages, no changes to `packages/shared` or the server. No screen looks different.

- **561:** the Report/Block controls on chat, profile and call have a line for the block and a line for the report, block first. Starting or finishing one leaves the other. A new attempt empties the line of its own kind, so the same failure is heard again. Each line is a polite live region (Android); on iOS a changed text is announced, and only while the screen still shows that person. An empty line takes no visible room.
- **721:** only the place in front speaks. While the call's screen is up, the chat or tabs under it (`src/ui/Underneath.tsx`) are not announced (iOS) and are hidden from the screen reader (both platforms). Their lines stay written and are not announced afterwards. A success under a call is still processed: a successful Block still closes the chat.
- **722:** a warning is spoken at once, and anything else waits its turn (`announceForAccessibilityWithOptions`, `queue`). A second warning from the same controls waits for the first.
- **723:** the success of one report no longer takes the line of a later report's failure, and the form stays open.
- **783:** an earlier report that failed does not keep a later one, which arrived, from being thanked: the person gets "Thanks" and the form closes. The box still holds the earlier one and shows it when the screen goes away.
- **A failed Block on a call** is spoken by the same rule as elsewhere (D-457): the line is a polite live region (Android); on iOS it is announced while the controls still show that person.
- **601:** a refused report that an equal one, sent earlier or later, got through since is not a new success: nothing is told to the box, so a newer failure is kept. If it answers the panel's latest report and the report line is empty, the person gets the usual "Thanks" and the form closes. `block.applied` works as before.
- **602:** "Try again" sends what the box holds and replaces only that very request (`started(request, { replacesOlder: false })`). Only a new report from the panel replaces an older one with another reason.
- **683:** a test that a report without a message stays beside one with a message.
- **562:** registration and the catalog load wait at most 10 seconds for the body of a 401, then fail like a lost connection. Nothing is asked of the server.

No test from before this slice was weakened. New tests: `__tests__/t033-s3f-two-lines.test.ts`, `__tests__/t033-s3f-public-401.test.ts`, `__tests__/t033-s3f-front.test.ts`. The hook shim (`test-support/reactShim.ts`) gained `useContext` and `unmount()`, which runs a component's effect cleanups.

Tests of this slice that changed:
- "starting a report or a block leaves the other line": old rule, a second Block left the first failure on its line until the answer; new rule, the line is empty until the answer. The other line is still untouched, and the clearing by success is still checked.
- "iOS announcements": old rule, the same failure from a new attempt was not announced; new rule, it is. A line that two answers leave unchanged is still read once.
- `t033-s3f-two-lines.test.ts` watches the announcement with options too and passes its text to the same check; the expected texts are unchanged.

Known and open:
- **725:** open until calls are switched on. The first failed Block on a ringing call has no announcement of its own on iOS, and on Android a ringing call stays silent too, because Block takes its controls away; the ended call writes it. A retry is announced.
- **784:** while a call's screen is up, the row of tabs, the storage warning and the update notice are not hidden from Android's screen reader.
- A further report about the same message or call, sent from the same screen after the thanks of 783, counts the earlier failure as read (the existing rule), so the box no longer shows it.
- A failure that arrives while a call covers the chat is never announced; the line is there when the call is closed.
- **724:** after a lost Block reply and a later `block.applied`, pressing Block again in the chat still open and losing that reply too says again that we don't know.
- Two warnings from different controls at the same moment (a report on the call and the call's failed Block): the later one may interrupt the earlier.
- The failed-request box has no iOS announcement.
- No device check with VoiceOver or TalkBack: not for the order or interruption of announcements, and not that Android still reads the first text of a line that was empty (it is 1x1 and out of the layout until then).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
