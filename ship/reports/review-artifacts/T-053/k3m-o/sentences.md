# Every sentence of the staff command that can be shown or kept, at 27db3829

**Fact**: of this command, or an event that cannot be undone. **State**: how things are; somebody else or time can change it.
**Kept**: stands again after Enter or a failed reading. "Sound" means that the kept part holds no state.

## Decisions (`decisions.ts`)

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| Done. / Closed. | fact | yes | sound; lost on the list after a failed page (785) |
| It is not known whether it was done. Look again in a minute. | fact, advice | yes | sound; lost as above (785) |
| It is not known whether it was closed. Look again in a minute. | fact, advice | yes | sound |
| The decision is about the newer account of the person. | fact | yes | sound |
| It changed meanwhile. Nothing was done. | fact | yes | sound |
| Busy. Nothing was done. Try again. / It did not work. Nothing was done. | fact | yes | sound |
| Nothing was done. | fact | yes | sound |
| Write one sentence of at most 500 characters ... / That is not a result ... / That sentence cannot be stored ... | fact | yes | sound |
| That is not there any more. / The person no longer has an account. / Already so. / The person is banned. / That end is not possible. / A call of this person is just being ended ... | state | only "Nothing was done." | sound |
| The report is closed already. / The report has not been opened. | state | only "Nothing was done." | sound |
| Now the person is ... / Now the bio ... / Now the report is ... / Now it is not there any more. / The person no longer has an account. | state | no | can contradict the page under it (435, 760) |
| What is true now cannot be read. Look again before doing anything. | fact, advice | no | sound |
| **Now the person is closed; no code was made. Look the handle up again ...** | **both** | no | **780: the fact is lost with the state** |

## Codes and the lost phone (`menu.ts`)

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| A code was made. / A linked code was made. | fact | yes | sound |
| The old account is closed. (before each sentence on the code) | fact, for good | yes | sound; doubled on the first page (781) |
| No code was made. / Busy. No code was made. Try again. / It did not work. No code was made. | fact | yes | sound |
| It is not known whether a code was made; nobody can see it. Make a new one. | fact, advice | yes | sound; the last line says something else (766) |
| No code could be made now. Look the handle up again in Somebody lost their phone. | fact, advice | yes | sound |
| This person has had another account since. No code was made. Look the handle up again. | fact, advice | yes | true, but the advice fails for the same handle (763) |
| That account is suspended or banned. / That person still has a living account. / That account is not there any more. | state | only the part on the code | sound |
| A colleague has closed this account meanwhile. / The person has deleted this account. | event, for good | yes | sound (723 is known) |
| That account is already closed. | state, for good | only "Nothing was done." and the way on | sound |
| That account changed meanwhile. Nothing was done. | fact | yes | sound |
| INVITATION_REQUIRED is off ... Nothing was done. | setting | only "Nothing was done." | sound |
| No account has that handle. | state | no | sound |
| That is your own account. No decision about it is made here. | state, rule | only the rule | sound; doubled after a lift (761) |
| That account is suspended. / banned. / closed, and this person has a newer account ... | state | no | sound |

## Readings (`WORDS`) and the window

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| Not read. | fact | yes | sound |
| Busy. Try again. / It could not be read. Nothing is shown. | fact | yes | sound; can stand twice (767) |
| Only the report could not be shown. | fact | yes | sound |
| That report is not there any more. | event, for good | no; yes after "no" to another report (360, 409) | true, since a report does not come back; on the page of the first report it is not said which one is meant |
| That report is about you. It cannot be read here. | state | only "It cannot be read here." | sound |
| **Your account is gone. Nothing could be read. Start the command again.** | **both** | **yes** | **783** |
| **Window is too narrow ...** | **state** | **yes in the plain code (68, 77)**, no elsewhere | **784** |
| Press Enter to read the page again. (`terminal.ts`) | advice | no | sound |

## The last line (`main.ts`), said once, after Ctrl-C or a closed terminal

| State | Kind | Judgement |
|---|---|---|
| done, not_done, code_not_made, closed_no_code, closed_code_unavailable, closed_code_lookup, closed_code_unknown, and the three "a code was stored that nobody saw" | fact, advice | sound |
| already_closed: That account was closed already. | fact | which account is not said (751) |
| none of these: It is not known whether the last decision was done. Look again in a minute. | fact, advice | wrong way on after an unknown code (766) |

**Result.** Sentences that hold a state and are kept: 783 and 784. Sentences that hold both and lose the fact: 780. All others are
sorted rightly. What is left is about places, not kinds: said twice (761, 767, 781), lost on the list (785), or beside a newer page
(435, 760).
