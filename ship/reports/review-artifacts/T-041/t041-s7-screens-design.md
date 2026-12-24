# T-041 S7: the screens for asking for a practice call (plan, no code)

App read at `9338b127` (S5e), contract at `39b974ee` (S6-0), server at `73790086` (S6c1b), server design revision 5b.
"Asker" = A, "asked person" = B. Paths are relative to `projects/yaarian/apps/mobile/`. No test was run: this is a plan.

## 0. First: where design, code and brief do not fit together

The server design can carry good screens. No change of the contract is needed. Five points must be known before the build:

1. **`practice_off` has two meanings.** It means "switched off for everybody" and "you are barred", and the contract does not say which. The brief wants *nothing at all* while practice is off; D-407 a wants a barred person to be told. The app cannot do both from this word.
   **Decision:** a build switch `PRACTICE_SCREENS_ENABLED = false` in `src/calls/rollout.ts`. While it is false there is no runtime, no request, no card and no text. It turns true with the launch build. From then on `practice_off` shows the user's sentence "Practice calls are not available to you right now." An emergency switch-off after launch therefore shows the same sentence to all; it is still true. A failed read, or a 404 from an older server, shows nothing.
2. **The app cannot read any practice call today.** `callApi.ts` reads the friend's `CallView`, and `friendshipId` is required in the slot. A practice call would end as `invalid_response`. The accept must also carry the header `Call-View: 2`, otherwise `acceptedByThisSession` is missing and B would never join. Slices P2a and P2b.
3. **The app branch does not have the contract yet.** Merging `9338b127` with `39b974ee`, and with `73790086`, was tried with `git merge-tree`: no conflict. The first commit of P1 is this merge.
4. **Nobody can confirm an email yet** (list row 9). The sentence about the email has no button until that exists.
5. **One deliberate difference from the server design, section 3.** It says that "the button only shows that it is working" until the 201. I open the full screen at the tap, with "Sending your request…" and "Cancel". Otherwise A could walk away from a working button and later be pulled into a call. The waiting sentence still comes only after 201 or 200, as the design demands.

## 1. The way through the app

### 1.1 Asker
| Step | What A sees | What A can do |
|---|---|---|
| Find friends -> profile | As today, and below the friend request a part "Practice call", only if A's own state is known, and A and B share a language | - |
| Choose | Languages both have (one alone is already chosen); the three fixed sentences, filled in; "They get this sentence and your handle." | "Ask for a practice call" (needs language and sentence) |
| Microphone | Only the first time: the phone's own question, **before** anything is sent (1.4) | allow, or not: "To talk, Yaarian needs your microphone. You can allow it in your phone's settings." Nothing is sent |
| Sending | Full screen, "Sending your request…" | "Cancel" |
| Waiting (201 or 200) | "Waiting for {name}. They may not see this right now. You can cancel at any time." | "Cancel" |
| No network | "No connection. Trying again." in place of the sentence | "Cancel" |
| Not sent (second 503) | "We couldn't send your request just now. Please try again." | "Try again", "Close" |
| B said yes | The call's screen, "Connecting…", then as in a friend's call | "End call" |
| Every other ending | "No practice call this time. {name} may be busy." | "Close" -> back to the profile |
| A cancelled | Nothing: the screen closes at once | - |

- The way always starts at one chosen person. There is no list "ready now", no "ask somebody else", no suggestion after an ending.
- **Friends** can be found and asked too (the server allows it, and discovery does not leave them out). The chat gets no new button.
- While waiting there is **no countdown and no progress bar**: a bar that ends would promise an answer, and it would show the length of the request.
- Android's back button means "Cancel" while sending or waiting, and "Close" at an ending. It is never a silent way out.

### 1.2 Asked person
- **The card** appears on top of whatever B is looking at, chat included, without sound, ring or vibration, and without moving what lies below. It stays away during sign-in and the first profile.
- Content: "{name} asks for a practice call", the sentence, "Yes, start the call", "Not now", and a link "Report or block".
- **One card at a time, the oldest first.** The card on the screen is never replaced under a finger. More of them: "1 more request" (plain number). The next one comes when the first is gone.
- Both buttons do nothing during the first second of a card, so that a tap meant for the chat is not a yes. Each tap carries the id of the request it was drawn for.
- **Yes:** full screen "Connecting to {name}…" with "Cancel", then the call.
- **Not now:** the card goes at once, with no text. The server is told in the background.
- **Late tap** (409 `conflict`): "This request is no longer open." and "Close". The same text whether A cancelled, it ran out, or B's other phone answered with "not now".
- **Answered on B's other phone:** the card goes without a text.
- **The card goes when the server says so**, not by the phone's clock.

### 1.3 Own state
| State | On a profile | In Settings (one line, no switch) |
|---|---|---|
| `ready` | the part "Practice call" | nothing |
| `practice_off` | "Practice calls are not available to you right now." | the same |
| `email_not_confirmed` | "Confirm your email to ask for practice calls and to be asked." | the same |
| unknown, failed, 404 | nothing | nothing |
| build switch false | nothing | nothing |

Settings has the line because someone who only wants to *be* asked never opens a profile. The state is read at start, at each socket open, and when a create or accept is refused with one of the two words.

### 1.4 The microphone is asked for before the request, not in the call
Today the phone's question comes only after joining (`liveKitMedia.ts:228`). With a friend that is a nuisance; here the other person has said yes in vain and a request of the day is used up. So the first tap on "Ask" and the first "Yes" call `capture.requestPermission()` first. Denied: nothing is sent, no yes is given, and the card stays.

## 2. The two machines

Both are pure functions: `next(state, input) -> { state, effects }`. No timer, no network, no screen inside. Every input carries `now`. The runtime (section 3) turns effects into requests and timers.

### 2.1 Asker (`src/practice/askMachine.ts`)
**Phases:** `none`, `sending`, `unsure` (key thrown away, reading the list), `waiting`, `notSent`, `refused(code)`, `noCall`, `joining`.
Beside the phase: `leaving`, the list of requests A has walked away from and that are not settled yet.
**Inputs:** `ask(to, name, language, prompt, key)`, `reply(request)`, `failed(status, code)`, `event(request)`, `read(request)`, `list(requests)`, `timer(kind)`, `online`, `foreground`, `cancel`, `retry`, `callSlot(free|taken)`, `blocked(accountId)`.
**Effects:** `post`, `readOne`, `readList`, `cancelRequest`, `endCall`, `join(callId, …)`, `setTimer(kind, delay)`.

**Rules**
1. **Key.** One UUID per tap on "Ask", in memory only, made by `newRequestKey()` next to `generateInstallId` in `installId.ts` (the only file where the surface test allows the native source). Repeats use the same key. The key is old 60 s after the first sending. "60 s" = the timer fired, **or** the clock says 60 s or more, **or** the clock went backwards. In doubt it is old: then the app reads instead of sending.
2. **503.** One repeat by itself after 2 s, same key. Then `notSent`. "Try again" does that once more. With an old key it reads the list first and takes a new key only if A has no open request there.
3. **No network** (also: no reply after 10 s, then the attempt is broken off). Pauses 2, 4, 8, 8 s and at every `online`, same key. **At most 6 creates a minute in all**, because repeats count towards the server's 10 a minute and a lost *reply* costs one too. After 60 s: `unsure`, read the list until it answers.
4. **What the list says in `unsure`:** an open request of mine to this person -> `waiting`; accepted -> `joining`; nothing -> `notSent`. The text stays "No connection. Trying again." until the list has answered.
5. **Reading while waiting:** about 5 s after sending; every 10 s; 2 s after the length is over; then every 2 s, ten times; then every 10 s. At once at `online` and `foreground`. One read at a time.
6. **The clock never ends a request.** Length = `expiresAt - createdAt`, counted from the first time this app saw the request; a later read does not start it anew. It only decides how often to read. Every delay is held between 2 and 10 s, so a phone clock five minutes wrong changes nothing that can be seen.
7. **A final word stays.** `accepted`, `cancelled`, `closed` win over `pending`, whatever arrives later. So the order of event, reply and read does not matter.
8. **Yes** counts as long as A is in `sending`, `unsure`, `waiting` or `noCall` for this request, also after `expiresAt`. A joins with the `callId`; the token decides whether the call still runs. 403 before ever joining -> `noCall`.
9. **Leaving.** "Cancel" closes the screen at once and puts the request into `leaving`:
   - id known -> send the cancel; repeat after 1, 2, 4, then every 10 s and at `online`, until answered;
   - no id yet -> wait for the reply to the POST; if there is none, read the list once and cancel what is there;
   - 409 on the cancel -> read the request: accepted -> `endCall` **once**, only because this run sent it, left it and never joined. A 503 to that "End" means done (D-444). Nothing of it is shown.
   - A new "Ask" waits in `sending` until the old one is settled. Otherwise it would meet A's own open request.
10. **Restart and second phone.** A request that this run did not send is never joined, never ended and never cancelled by itself. If a create meets it (409 `conflict`, own open request in the list), A reads "You already have an open request." with "Cancel it" and "Close".
11. **409 `conflict` on a create:** read the list. B's open request to A -> show B's card. My own -> rule 10. Accepted with a running call, or nothing -> "This isn't possible right now. You may be in a call on another device."
12. **Block:** a block of this person by A, here or on another phone, ends the waiting at once and is a `leaving`.

### 2.2 Asked person (`src/practice/answerMachine.ts`)
**State:** the known open requests to me, `shownId`, `dismissed` (ids, in memory), `answering` (`none`, `yes`, `leaving`, `said(text)`).
**Inputs:** `event`, `list`, `read`, `yes(id)`, `notNow(id)`, `cancel`, `accepted(view)`, `failed(status, code)`, `timer`, `online`, `foreground`, `callSlot`, `blocked`.
**Rules**
1. A request enters by event or list, only while `pending`, addressed to me, and not dismissed. The list is read at start, `online` and `foreground`. A list started *before* an event may not remove that event's request.
2. One read 2 s after its length is over, then every 10 s, at most six times, then the card goes: a card nobody answers for must not stand for ever. The next list may bring it back.
3. **Yes:** `accept`, repeated after 1, 2, 4 s on 503 or no network, 10 s in all. The same session always gets the same call back, never a second one.
   | Answer | What happens |
   |---|---|
   | 200, `acceptedByThisSession: true` | join |
   | 200 without it, or false | the call is already over: "The call could not be set up.", no join, no "End" (corrected, F-T-041-2212; another phone gets 409) |
   | 409 `conflict` | read the request. Final -> "This request is no longer open." Still open -> the card again, with "You can't accept while you are in another call." |
   | 409 `not_available` | "No practice call this time." The card goes. The request runs out by itself; no decline is sent |
   | `practice_off`, `email_not_confirmed` | the sentence from 1.3 |
   | 404 | "This request is no longer open." |
   | nothing after 10 s | "The call could not be set up." and rule 4 |
4. **Cancel after yes:** wait for the reply, then end the call. No clear reply: send a decline; on 409 read request and call, and end the call only if `acceptedByThisSession` is true (as `correctRetired` does today). B's second phone therefore never ends a call that this phone did not take.
5. **Not now:** remembered as dismissed at once. The decline is sent, 3 tries. If all fail, the request runs out; that is the same for A.
6. A block of the asker removes the card at once, before the server answers.

### 2.3 Where the cases of the brief are decided
| Case | Rule | Case | Rule |
|---|---|---|---|
| key and repeats | A1, A3 | late yes, on the screen / after leaving | A8 / A9 |
| times of reading | A5 | restart, second phone | A10, B3, B4 |
| 503 | A2, B3 | wrong phone clock | A1, A6 |
| no network | A3, A4 | crossing requests | A11 |

## 3. What is reused, what is new, where they meet

**Reused as it is:** media, token repeats (`tokenProvider.ts`: 4 tries in 10 s, enough for the 503 right after `accepted`), hang-up, the 20 s without the other person, `callReads.ts` with a delay function, `SafetyPanel`, `SafetyNotices`, `handleBookFor`, `watchForeground`, the socket and `EventBus`, `scope.owned`.

**Changed:** `callApi.ts` gets separate methods for practice calls with `TalkCallView`. **Not one union schema:** `serverData.ts` does not drop unknown keys inside a plain union, and D-260 needs that. The kind is known before each read. `CallController` gets `joinPractice(...)`, which makes a slot directly in `joining`. In the slot `friendshipId` may be null; a practice call is compared by `requestId`.

**New:** `src/practice/` with the two machines, `practiceApi.ts` and `PracticeRuntime`; `src/ui/PracticeLayer.tsx`.
- **`PracticeRuntime`** belongs to the session, like the calls. It lives on when a screen is closed. On sign-out `finish` cancels an open request, declines nothing, and has the 5 s that sign-out allows today.
- **`PracticeLayer`** stands in both returns of `SignedInApp`, with a fixed key, so opening a chat does not restart it.

**What lies on top of what:** call screen > "Connecting" > card > waiting or ending > the app.

| Meeting | What happens |
|---|---|
| A friend rings while a card is up | The ring covers the card. The server ends the request within about a second; the card is gone afterwards |
| A friend rings while A waits | The ring lies on top. A accepts: the request ends, and A sees **no** "No practice call" after the call. A declines: the waiting goes on, unless the server has closed it |
| A request arrives during a call | The server holds it; no card. If one is still known, it is hidden while the call's screen is up, also at "The call ended.", and comes after "Close" only if a fresh read says `pending` |
| B's card while B waits for C | The card lies above the waiting. B says yes: B's own request ends by the server; no ending text for it |
| Yes for A, but the phone's call slot is taken | `joinPractice` returns false. First `controller.refresh()`; if the slot becomes free within 10 s, join; else the call ends by the 30-second loop. A ring is never declined because of this |
| Two phones of B | Both show the card. The first yes wins; the other card goes with the event or the next read |

**The name.** A takes it from the open profile. B reads it once from A's profile when the card comes; the card waits up to 1.5 s for it, then says "Someone". The runtime keeps the name for the call. The fallback is "Someone", never "Your friend". **At no end of a request or call may the app read a profile or the friends again** (S5 rows 17, 18, 23): its timing would show a block.

## 4. Texts

New file `src/viewmodel/practiceTexts.ts`. No text is written anywhere else.

| Where | Text | Why so |
|---|---|---|
| Part on the profile | "Practice call" / "They get this sentence and your handle." | says what B sees |
| Button | "Ask for a practice call" | |
| Sending | "Sending your request…" | does not name B: the wait says nothing about B |
| Waiting | user's sentence | the same for shown and held |
| No network | "No connection. Trying again." | never "no call": it may exist |
| Not sent | user's sentence, D-477 14a | does not name B |
| Any ending | "No practice call this time. {name} may be busy." | one text for "not now", run out, block, other call, held. Never "declined" or "offline" |
| `not_available` | "A practice call with {name} isn't possible right now." | the same for block, closed account, unknown, missing language |
| `day_limit` | "You have asked often in the last 24 hours. Please try again later." | about A only |
| `person_limit` | "You have already asked {name} in the last 24 hours. Please try again later." | counts A's own requests, no word about answers |
| `rate_limited` | today's text | |
| 400, unknown word | today's "Something went wrong. Please try again." | |
| Barred | user's sentence, D-407 a | |
| Email | "Confirm your email to ask for practice calls and to be asked." | B reads it only about themselves |
| Card | "{name} asks for a practice call" / "Yes, start the call" / "Not now" | "Yes" says that a call starts now |
| Late tap | "This request is no longer open." | the same for cancelled and closed |
| Yes, but not possible | "No practice call this time." | without "{name} may be busy": B does not learn of A's state |
| Call, beginning | "This call ends by itself after {n} minutes." | n from `endsAt - createdAt` |
| Two minutes before | "About two minutes left." | |
| Ended at its time | "The time for this call is over." | only if the server's reason is `ended` and the length is nearly used up; else "The call ended." |

The server counts the last 24 hours, not the calendar day (`talk/facts.ts:96`), so no text says "tomorrow". The **sentences** say language names: a small table for the eight codes of the server's list (English, Urdu, Punjabi, Arabic, Spanish, French, Hindi, Bengali). An unknown code is shown as the code. The rest of the app keeps its codes; that is a task of its own.
`surface.test.ts` forbids some words in every source file: the builder runs it first.

**Screen reader, large type, both platforms**
- Android reads a changed text through `accessibilityLiveRegion`. iOS has none: use `AccessibilityInfo.announceForAccessibilityWithOptions`, as `ReportPanel` does. One helper `useSpoken(text)` for the practice screens **and** the call's screen (closes F-T-041-784). Each text is said once, not at each drawing. A read that brings the same state says nothing.
- A card is announced once: "{name} asks for a practice call." The focus is not moved: B may be typing.
- Under a full screen nothing can be reached. Today the **row of tabs lies outside `Underneath`** and stays reachable on Android during a call (F-T-033-704). It moves inside, and `Underneath` also covers for the practice screens. The card does *not* cover: the app below stays usable.
- Every full screen and the text of the card scroll; the buttons stay fixed and visible. The card takes at most 60 % of the height. At the largest type the two buttons stand below each other. Buttons are at least 48 high.
- "Yes" and "Not now" differ by words, not only by colour. Notch and keyboard: the card keeps to the safe area at the top.

## 5. The five words, and old against new

- `src/api/errors.ts`: `ErrorBody` gets `TalkRefusalCode` **from the contract**, not a copied list. Then `errorText` does not compile until all five have a text. The strictness stays: an unknown word or an extra field is still `internal`, with its HTTP status.
- `errorText` has no name in its hands. It gets neutral texts; the texts with `{name}` come from `practiceTexts.ts`.
- `practiceApi.ts` decides by **status first, word second**: 409 with an unknown word -> read the list, then the generic text, and no repeat. 5xx -> the way of 503. So a later sixth word needs no forced update.
- 429 with `day_limit` or `person_limit` is final: "Close", no "Try again". After 429 `rate_limited` there is "Try again", but no repeat by itself.

| App | Server | Result |
|---|---|---|
| old | new | the two events are ignored (tested today for unknown types); no card; the request runs out; A sees the usual ending |
| new, switch false | any | nothing |
| new, switch true | old | 404 for the own state -> nothing |
| new | newer, with extra fields in a request or call | dropped, not shown, not logged (D-260) |

## 6. Slices

Each at most about 350 changed lines, half of them tests. My raw estimates are multiplied by 1.8, the measured factor of S5. **Past 400 a slice is cut again before its review.** All critical-path rules as usual; none touches `packages/shared`. In all of them `PRACTICE_SCREENS_ENABLED` stays false, and `CALL_ACCEPT_ENABLED`, `CALL_START_ENABLED` and `NATIVE_CAPTURE_ENABLED` are not touched (T-039).

| Slice | Content and files | Lines | Needs | Before S6c2/S6d? |
|---|---|---|---|---|
| **P1** Words and requests | Merge of the bases. `api/errors.ts`, `viewmodel/errorText.ts`, new `practice/practiceApi.ts` (create, list, one, action, own state; break-off after 10 s), `newRequestKey`, the switch | 300 | S5e, S6-0 | **yes, at once** |
| **P2a** Reading a practice call | `callApi.ts` (own methods, header), `callTypes.ts`, `callReads.ts`, identity with `requestId` | 300 | P1 | yes |
| **P2b** Joining a practice call | `CallController.joinPractice`, end reasons, the name in `callRuntime.ts`, `callUi.ts` | 340 | P2a | yes |
| **P3** Asker's machine | `practice/askMachine.ts`, pure | 350 | P1 | yes, beside P2 |
| **P4** Asker's runtime | `practice/PracticeRuntime.ts`: timers, reads, leaving, late yes, sign-out | 350 | P2b, P3 | yes, with a stand-in server |
| **P5** Asked person's machine | `practice/answerMachine.ts`, pure | 310 | P1 | yes, beside P2 to P4 |
| **P6** Asked person's runtime | second half of the runtime, both together, the meetings of section 3 | 350 | P4, P5 | yes, the same |
| **P7** Layer and waiting | `ui/PracticeLayer.tsx`, `ui/PracticeWait.tsx`, `Underneath`, row of tabs, `useSpoken`, back button, `practiceTexts.ts` | 350 | P4 | yes |
| **P8** Asking | `ProfileScreen` part, language names, own state there and in Settings | 260 | P7 | yes |
| **P9** Card | `ui/PracticeCard.tsx`, "Connecting", name, order, one second, "more" | 350 | P6, P7 | yes |
| **P10** Microphone first, report and block from the card | permission before "Ask" and "Yes"; `SafetyPanel` with context `profile` | 240 | P8, P9 | yes |
| **P11** Time of the call | beginning, two minutes, end text; call screen scrolls and speaks on iOS | 260 | P2b, P7 | yes |
| **P12** Against the real server | two app runtimes against the real backend; README of the app | 250 | P10, P11, **S6d2** | **no** |

Turning the switch on is not a slice. It is one line, after P12, the server's launch conditions, T-039 and a trial by ear on two phones.

### 6.1 Tests, and one deliberate fault for each promise
Tests run without a drawn screen (`reactShim.ts`, `uiHarness.ts`, `callFakes.ts` with `FakeClock`). What section 12 of the server design asks from the screens is marked †.

| Slice | Test | Fault that must be caught |
|---|---|---|
| P1 | each of the five words through the real decoder †; unknown word and extra field refused †; 503 with status kept; extra field in a request dropped | one word left out; `strictObject` loosened |
| P1 | key is a v4 UUID; no key when the source fails, and then nothing is sent | a fixed key |
| P2a | practice call with an unknown extra field is read and the field dropped; accept sends `Call-View: 2` | header removed; union schema used |
| P2b | another `requestId` -> not this call; first token twice 503, then joined †; already ended call -> no call screen, "No practice call this time." †; no profile or friends read at any end | comparison removed; a read put in at the end |
| P2b | all tests of friend calls stay unchanged | - |
| P3 | 503, then 201 with the same key: one request, no error left †; 503 each time: the sentence, and no waiting text before †; "Try again" after 60 s reads the list first † | new key at the repeat; list left out |
| P3 | no reply for 60 s: key gone, list read †; at most 6 creates a minute | limit removed |
| P3 | yes after `expiresAt`, still waiting: join †; `accepted`, then a late `pending`: still accepted; three reads do not lengthen †; clock five minutes wrong, both ways, and jumping: same reads † | clock ends the request; length counted anew |
| P3 | the same waiting text for shown and held † | text by a condition |
| P4 | both events lost, yes at second 3: joined before second 20 † | interval 25 s |
| P4 | yes after leaving: one "End", never a second †; "End" answers 503: nothing shown †; restart and second phone: no "End", no cancel † | the condition "this run sent it" removed |
| P4 | leaving before the POST has answered; without network, then `online`; new "Ask" waits | cancel sent only once |
| P5, P6 | late tap; yes repeated after 503 gives one join; second phone took it: no join, no "End"; event during an older list stays | marker not checked; list wins always |
| P6 | each row of the table "Meeting" | order of layers changed; ring declined |
| P7, P9 | the same state read three times is said once; tabs unreachable under full screens, reachable under a card; back = cancel; tap in the first second does nothing; a tap for a card that has changed does nothing | live text at each drawing; row of tabs put back outside |
| P8 | no part without a shared language or with an unknown state; switch false: **no request goes out and no text exists** | switch ignored in one place |
| P10 | denied: nothing sent; block removes the card before the reply | permission after the POST |
| P11 | end by hand at minute 5 is not "time is over"; length from the reply, not 30 fixed | fixed 30 |
| P12 | ask, yes, both in the call; "not now"; held; block while open; cancel against yes, 20 times | - |

### 6.2 Order
P1 first. Then two seats can work beside each other: **P2a, P2b** and **P3, P5** share no file. Then P4, P6, P7. P8, P9 and P11 can go beside each other after P7 (P9 also needs P6). P12 last.
**The first slice can start at once.** Its base is the merge of `9338b127` and `39b974ee`; it needs neither S6c nor S6d. If S5e gets another fix pass, P1 merges it in; so far S5e changes none of the source files of P1. P2b (`callRuntime.ts`, `callUi.ts`) and P7 (`Underneath`, `SignedInApp`) do build on files of S5e, so they start after its review.

### 6.3 Not in these slices
The setting "practice requests on/off" (S6e1), push, the friend request after a call, language names in the rest of the app, confirming the email.

## 7. Question for the user

**1. Somebody has asked for a practice call and is waiting. Then they leave the app for a moment, for instance to read a message. What should happen to the request?** While the app is in the background the phone may stop it, and there is no push message yet. If the other person says yes in that time, they wait alone for up to 30 seconds, unless the asker comes back.
- **(a) Recommended:** the request stays open. If the asker comes back in time, the call starts. A short look elsewhere costs nothing. The price is that a yes is sometimes in vain.
- **(b)** The app cancels the request as soon as the asker leaves it. A yes is then rarely in vain. The price is that every short look elsewhere ends the request, and only two a day to the same person are allowed.

Only one rule of P4 depends on it; P1 to P3 do not wait. Everything else in this plan is decided here.

## 8. The three weakest places

1. **A yes in vain.** The asker's app is in the background, was stopped, or lost the network at the wrong moment. B then sits in "Connecting" and "Waiting" for up to 30 s. The plan makes it rarer (reads at return, microphone asked first), but only a push or a ring to the asker would cure it.
2. **The meetings.** Two machines, one call slot, friends' rings, two phones and the server's sweep. Each is simple alone; the table in section 3 is reasoned from the code and not tried. P4 and P6 are the slices most likely to grow past 400 lines and to be cut again.
3. **Nothing has been seen on a phone.** The tests have no drawn screen. The card above the keyboard, the largest type, iOS announcements while someone types, and Android's back button are only planned. `nativeBridges.ts` has a way to the microphone for Android only, and while capture is off every platform answers "denied". So P10 can be tested only with a stand-in, and a trial by ear, above all on iPhones, waits for T-039.

## 9. What I checked and what not
- **Read:** the files named above, the contract, the create and accept rules of the server, the texts and tests named. **Tried:** only the two merges, without writing a branch.
- A call that ends at its time gives `call.ended` with the reason `ended` (`calls/end.ts:30`), the same word as other ends by the server; hence the second condition in section 4.
- **Not checked:** the accept beside others in the server's branch as far as it goes (I read its rules, not its tests), and the end-to-end script (S6d2), which did not exist yet.

## 10. Decisions during the build (orchestrator, 2026-12-24, from the questions of P3's builder)
1. **`unreadable` (a success that could not be read), then nothing in the list:** the usual ending, "No practice call this time. {name} may be busy.", never "not sent". Rule 4 stays for a lost connection.
2. **The call slot has three values: `free`, `ringing`, `talking`.** A request closed during `talking` ends silently. Closed during `ringing`: the ending shows once the ring was declined or ran out; if A accepted the ring, silent. A yes waits in both for up to 10 s.
3. **An accepted request found in the list while no id is known** counts as this phone's only if requester, person, language and sentence match, this run had not seen its id before the tap, and only one fits. Rest of the risk: A's other phone with the same three choices while this phone's reply was lost. Accepted.
4. Reading the list after leaving without an id repeats like the cancel and gives up after 120 s. One join for each request.
5. **For P6 (F-T-041-2112):** the practice accept has no time limit of its own; the runtime gives it one of 10 s by its signal.
6. **Before the first new sentence or the kind `open` (F-T-041-2103):** one request with a sentence or kind that an installed app does not know makes its whole list unreadable. Decide then: read the list item by item and leave out what cannot be read. Not needed for the launch, because the app and the server know the same words.

### The asked person's machine (from the questions of P5's builder, all as recommended)
1. `ringing` and `talking` both hide the card. On `free` the request is read and shown only if still `pending`; the first second counts anew. The runtime reports `talking` until "Close".
2. Yes was taken but the slot is not free: wait up to 10 s, then "The call could not be set up." and end the call once (this session accepted and never joined). The other call is never touched, a ring never declined.
3. 429, 400 or 401 to the yes: "The call could not be set up." and the clean-up of rule 4.
4. `unreadable`: the same yes once more; the second time as 3.
5. After 409 `conflict` the read is repeated within the same 10 s, then as 3; 404 = "This request is no longer open."
6. The clean-up of rule 4 and "Not now": 3 tries each, also at `online`, then the server ends it.
7. `leaving` is a list of its own: the next card shows at once; a request in it never comes back as a card.
8. A block of the asker (here or on another phone) during a yes or before the join: like "Cancel", without a text.
9. A text stays until "Close" (input `close(id)`); only then the next card.
10. Only the card on the screen is read; the length counts from first sight, never anew. A hidden one whose length is over is read before it is shown.

### Joining (from the questions of P2b's builder)
1. `joinPractice` takes the call as read from the server and the expected request (id, both people). For A, P4 reads `GET /v1/calls/:id` first; that read, its repeats and the token's 10 s must fit into the 30 seconds of D-302. A call read as ended makes no slot.
2. While this phone has never joined: an end by event, read or 403 shows no call screen; the caller gets the word "over". A block closes it without a word. After joining everything is as today.
3. The snapshot carries the server's `createdAt` and `endsAt` of a practice call; P11 decides what "nearly used up" means.
4. "The call ended." on the screen still counts as `talking`; an ended slot without a screen is free.
5. **After `joinPractice` returned true the caller gets exactly one of `connected` and `over`** (finished, never connected, for whatever reason). The controller sends the "End" itself where one is needed; the caller never sends one after `over`. The asker's machine has a safety net of 25 s for the case that neither word comes, and only then sends one "End".
6. **The whole join has 20 s** in the controller (token, room, sound), then "End" and `over`: below the machines' 25 s and the 30 s of D-302. `over` carries whether it came by a block; then the caller shows no text.
   Read from the code, not measured: today a join may take 35 s at most and still succeed (sound and token 10, signalling 10, media 15). 20 s cuts the slowest ones, which would not fit into the 30 s anyway. **Before the switch: compare the 20 s with the joins measured in the phone test (T-039).**

### After the second review of the asked person's machine (for both machines, P4 and P6)
1. **`joinOver` carries `silent`** (F-T-041-2296): true after a block and after the person's own "End call" while connecting; then no text.
2. **A join refused while the slot is free** (2297) is tried again only after a pause of 1 s, within the one 10 s.
3. **Taking the slot back silently** (2300): the controller needs a way for "Cancel" and a block during a join that shows no ended screen; "End" is sent by one side only. It belongs to P4 (first user); P6 uses it.
4. The two words may come before `joinPractice` has returned; the runtime reports `talking` before `joined`.

### The asker's runtime (from the questions of P4's builder)
1. The machine's 25 s net starts when `joinPractice` has returned true; before that the runtime's own limits hold.
2. The call is read at once, then after 1, 2 and 4 s, 8 s in all; then one "End" and `joinOver`. 403 or 404: `joinOver` without "End".
3. Taking a join back returns a promise that settles with the answer to "End" (or after 10 s); a new request waits for it.
4. Sign-out feeds `cancel` into the machine and carries on until nothing is left behind, 5 s at most. A join that the controller holds is ended by the calls' own sign-out.
5. The door for the screens also has "Cancel it" for an open request of the other phone.
6. A block on this phone reaches the runtime by the server's `block.applied`; with the socket down the asker sees the usual ending.

### The first screens (from the questions of P7's builder)
1. Between the yes and the call's screen (reading the call, waiting for the phone): "Connecting…" with "Cancel".
2. "No connection. Trying again." only when the runtime reports `offline`; otherwise "Sending your request…" (corrects rule 4 of section 2.1 for an unclear answer with a working connection).
3. The practice screens are no overlay: the app below is not drawn but kept, and the box for a failed block stays visible below them.
4. All sentences live in `practiceTexts.ts`; `errorText.ts` takes its five from there.
5. Every button of the app is at least 48 high (visible in the whole app).
6. At "You already have an open request." the back button means "Close", never "Cancel it". Under a friend's call a practice screen is silent and takes no back button.

### The asked person's runtime (from the questions of P6's builder)
1. A block without an answer, or with 5xx: the person counts as blocked in this run of the app; only a clear 4xx without `block.applied` takes it back.
2. Sign-out ends only a call whose reply said "accepted by this session"; an unclear one is left to the server's 30 seconds.
3. The asker's lists also go to the asked person's machine, not the other way round.
4. `requestsOn` is read as soon as the contract of S6e1 is merged into the app.
5. While a yes is on its way or connecting, the asked side reports `talking` to the asker's side; if the yes fails and my own request still lives, its waiting goes on.
6. **`blockPeer` tells three things apart** (F-T-041-2336): stored, clearly refused (4xx), unknown (no answer or 5xx). Only "clearly refused" may become `blockFailed`. Built with P6b.
7. The promise of `takeBackPractice` only says "it is over". Whether the "End" worked is not needed: the controller sends one, and the server's 30 seconds do the rest. The list for P6 is corrected.
