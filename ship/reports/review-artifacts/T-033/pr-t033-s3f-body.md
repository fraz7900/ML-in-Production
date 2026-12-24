## T-033 S3f: block and report messages side by side, and small gaps (app only)

Stacked on S3e (`ef354c3e`). No packages, no changes to `packages/shared` or the server. One new word on screen: "Sending…".

- **One report at a time (D-466):** while a report is on its way, for at most 30 seconds, every "Send report" (chat, profile, call) is disabled, reads "Sending…" and is told to a screen reader as busy; "Try again" for a report in the box is disabled too. Reading, chat, Block, Back and closing the form stay possible, and a Block in the box can still be tried again.
- **A failed report is held** until the same report has arrived or the person closes it (821, 841, 842). When a different report is sent, the earlier failure moves from the panel to the box.
- **The box** shows one person and their newest report, then "and N more" (counting the person's other reports and other people). "Try again" and "Close" act on what is shown; the next one appears after. A report that fails again in "Try again" goes behind the person's others (865), and one that is closed in the box does not come back from a panel (864). "Try again" is grey only when there is nothing to send: a Block on its way does not hold up a report, nor the other way round (861). The thanks closes the form only if the reason and the message are still those that were sent (862). Before, "Try again" sent all of a person's reports at once and "Close" dropped them all.

- **561:** the Report/Block controls on chat, profile and call have a line for the block and a line for the report, block first. Starting or finishing one leaves the other. A new attempt empties the line of its own kind, so the same failure is heard again. Each line is a polite live region (Android); on iOS a changed text is announced, and only while the screen still shows that person. An empty line takes no visible room.
- **721:** only the place in front speaks. While the call's screen is up, the chat or tabs under it (`src/ui/Underneath.tsx`) are not announced (iOS) and are hidden from the screen reader (both platforms). Their lines stay written and are not announced afterwards. A success under a call is still processed: a successful Block still closes the chat.
- **722:** a warning is spoken at once, and anything else waits its turn (`announceForAccessibilityWithOptions`, `queue`). A second warning from the same controls waits for the first.
- **A failed Block on a call** is spoken by the same rule as elsewhere (D-457): the line is a polite live region (Android); on iOS it is announced while the controls still show that person.
- **601:** a refused report that an equal one got through meanwhile (a late success) gets the usual "Thanks" and the form closes. `block.applied` works as before.
- **602:** "Try again" drops no other failure.
- **683:** a test that a report without a message stays beside one with a message.
- **562:** registration and the catalog load wait at most 10 seconds for the body of a 401, then fail like a lost connection. Nothing is asked of the server.

No test from before this slice was weakened. New tests: `__tests__/t033-s3f-two-lines.test.ts`, `__tests__/t033-s3f-public-401.test.ts`, `__tests__/t033-s3f-front.test.ts`, `__tests__/t033-s3f-one-report.test.ts`. The hook shim (`test-support/reactShim.ts`) gained `useContext` and `unmount()`, which runs a component's effect cleanups.

Tests of this slice that changed:
- "starting a report or a block leaves the other line": old rule, a second Block left the first failure on its line until the answer; new rule, the line is empty until the answer. The other line is still untouched, and the clearing by success is still checked.
- "iOS announcements": old rule, the same failure from a new attempt was not announced; new rule, it is. A line that two answers leave unchanged is still read once.
- `t033-s3f-two-lines.test.ts` watches the announcement with options too and passes its text to the same check; the expected texts are unchanged.

Older tests changed for D-466:
- `t033-s3e-safety-notice.test.ts`: three 642 cases and the 661 control now expect the older failed report to be held (it used to be replaced by another reason). The 541 case and the two "both fail" 661 cases now expect "Try again" to send one report per press, newest first; the 541 case also expects the refused report behind the other one (865). The box test counts four redraws: it listens twice.
- `t033-s3f-two-lines.test.ts`: the cases that needed two reports on their way at once are gone (601 "two sends" and "says nothing for the ignored one", 701 "no thanks while unanswered", "an older Try again"). The 602 case now expects the newest report to be sent and the older one kept. The iOS announcement case expects the second tap to send nothing. Its helper finds the button under either name.
- `t033-s3f-front.test.ts`: the 723 and both 783 cases are gone, as their overlap cannot happen; `t033-s3f-one-report.test.ts` covers what holds now.

Known and open:
- **725:** open until calls are switched on, and it concerns iOS and Android. The first failed Block on a ringing call has no announcement of its own, because Block takes its controls away: the ended call writes it, in a line that is no live region either. A retry is announced.
- **784:** while a call's screen is up, the row of tabs, the storage warning and the update notice are not hidden from Android's screen reader.
- "Close" on the ended call closes the failed report that the call's controls are showing.
- Two failed reports about one person read the same in the box; only "and N more" tells that there is another.
- A report that was never answered frees the button after 30 seconds, but its request runs on and may still arrive.
- A failure that arrives while a call covers the chat is never announced; the line is there when the call is closed.
- **724:** after a lost Block reply and a later `block.applied`, pressing Block again in the chat still open and losing that reply too says again that we don't know.
- Two warnings from different controls at the same moment (a report on the call and the call's failed Block): the later one may interrupt the earlier.
- The failed-request box has no iOS announcement.
- No device check with VoiceOver or TalkBack: not for the order or interruption of announcements, and not that Android still reads the first text of a line that was empty (it is 1x1 and out of the layout until then).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
