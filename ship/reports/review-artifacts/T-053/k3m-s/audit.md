# K3m S display audit

All references are under projects/yaarian/services/backend/src/staff at 27db3829. This is a source review with selected runtime checks. See REPLAY.md for scripts and logs.

## Sentences

| Source | First display and later displays |
|---|---|
| decisions.ts 88–110, 229–235 | Done and the successor qualification describe the decision taken. Missing, no living account, already, banned, bad end and ending call reduce to Nothing was done. The call retry and running-server condition go with the current state. Changed keeps the change and refusal. Busy and storage failure describe the attempt. Retry asks for another attempt without promising success. Unsure uses the separate heading. |
| decisions.ts 237–301 | Closed is the action taken. Missing, already closed and never opened reduce to the refusal. Bad outcome and bad note describe the supplied input. The note-length guidance is constant. Changed drops the flags. Busy and storage failure are as above. Unsure uses the same heading. |
| decisions.ts 168–206, 220–223 | The heading keeps uncertainty and the wait instruction. Unreadable, gone, standing with reason and end, bio comparison, preserved and closed flags go away on Enter. Lost phone mixes the durable no-code fact with the transient standing in line 175. See 780. |
| decisions.ts 326–423 | Fresh report flag drift and changed bio retain refusal alone with the change notice. Closed and deleted accounts drop the no-living-account statement. Cancellation keeps Nothing was done. The first bio redraw uses a different snapshot from the refusal in 435. |
| menu.ts 13–51, 85–110 | The visible code stays on its page only. Made, linked and closed receipts record history. Barred and living keep no code. Missing also keeps the lookup hint. Busy, storage failure, left, changed and uncertain issuance describe the attempt. Make a new one after an unknown answer is generic guidance. After a closure, uncertain or failed issuance instead directs a lookup. The two versions of the receipt can overlap on the first screen in 781. |
| menu.ts 64–82, 112–201 | Cancel and disabled invitations keep the refusal. Missing handle drops its current answer. Own keeps the rule. Suspended, banned and newer living or barred account answers disappear. Changed account and colleague or person closure are history. Generic already closed drops the state and keeps refusal and lookup. Missing, barred and failed second checks drop mutable facts or use WORDS. Busy and storage failure describe the attempt. Invitation width handling differs from lost phone in 784. |
| menu.ts 203–212, 279–280, 304–335, 360–373, 409, 433–438 | Busy and failed reads refer to the attempted read. Reader gone retains restart guidance even on recovery in 783. Missing report normally drops, about-you retains the rule, not asked retains Not read. Declines and list failures can bypass wordOutcome. Deleting the declined second report really does leave it gone, so the persistent missing-report line in the exploratory assertion was not graded. |
| menu.ts 231–245, 311–318, 380–393, 442–453 | Done, uncertainty and Not read survive ordinary Enters on the report. Done survives the lift list. Back ends local notices. Sticky survives failed reads through the first successful page. On the fallback list that page consumes sticky while the local failure continues in 785. |
| main.ts 15–30, 91–98 | Done, not done, code not made and the default unknown refer to the last decision. Already closed now uses past tense and lookup guidance, with the referent issue in 751. Closed with no code, unavailable, changed lookup, unknown and unseen describe the old account and issuance outcome. Unseen plain codes direct a fresh issuance. Unseen linked codes direct lookup. No type-code promise remains. |
| terminal.ts 51–101 | Replay is set by the code page and the unannotated main menu. A prompt asked without another print inherits the last page. A confirmed action prompt has a non-replayable screen. The observed code count was one per visible page across 92, 120, 18 and 115 columns and zero after acknowledgement including captured history. Four real close cases covered intact and split words. The excluded 720 burst schedule was not tested. |

## Older tests

The K3i constant and K3k line 217 still match the prescribed route. K3l normalizes whitespace in the changed prompt and checks the lookup on the page and on exit. Its stale-content checks remain. K3k resize now expects cancellation at unchanged width and checks absence of both prompt and handle. It sends Enter there, so that branch alone does not prove rejection of close. The independent terminal probes type close. Ordinary resizing still tests successful closure and changed-width cases still test no closure or invitation.

## Faults

The mark file has 11 distinct names. Each name also identifies its log. Red means detected by the selected K3m file.

| Mark | Change | Result |
|---|---|---|
| earlyCode | Extra earlier code page | Red 753 |
| rawRepeat | Unformatted code after Enter | Red 753 |
| wrongPage | Read declined id in place of original | Green rule, red independent marker check |
| declineNoNote | Lose decline notice | Red both 754 cases |
| lostRetry | Remove retry from retained uncertainty | Green rule |
| dropChange | Lose change receipt on Enter | Red bio and bars 393 |
| openOnEnter | Log Enter as another open | Green rule |
| staleCall | Keep ending-call statement | Red sorting call_ending |
| doubleSecond | Duplicate retained array for second Enter | Red sorting two Enters |
| wrongCodePage | Replace code page title | Red 753 |
| loseOnList | Clear sticky on failed report read | Red sorting failed list |

The green results describe only those files. The old screen and pause probes independently check open counts on the unmodified command. The first two faults replay 753. The rest are independent.
