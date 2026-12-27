# Every sentence of the staff command that can be shown or kept (K3n)

**Fact**: of this command, or an event that cannot be undone. **State**: how things were seen when read.
**Kept**: stands again after Enter or a failed reading. Apart from backlog items 783 and 784, no kept sentence holds a state.

## Decisions (`decisions.ts`)

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| Done. / Closed. | fact | yes | sound; kept beside `"Only the report could not be shown."` across Enters (785) |
| It is not known whether it was done. Look again in a minute. | fact, advice | yes | sound; kept beside `"Only the report could not be shown."` across Enters (785) |
| It is not known whether it was closed. Look again in a minute. No code was made. Look the handle up again in Somebody lost their phone. | fact, advice | yes | sound (780: unconditional for `lostPhone` `unsure`, said once per page) |
| The decision is about the newer account of the person. | fact | yes | sound |
| It changed meanwhile. Nothing was done. | fact | yes | sound |
| Busy. Nothing was done. Try again. / It did not work. Nothing was done. | fact | yes | sound |
| Nothing was done. | fact | yes | sound |
| Write one sentence of at most 500 characters ... / That is not a result ... / That sentence cannot be stored ... | fact | yes | sound |
| That is not there any more. / The person no longer has an account. / Already so. / The person is banned. / That end is not possible. / A call of this person is just being ended ... | state | only `"Nothing was done."` | sound |
| The report is closed already. / The report has not been opened. | state | only `"Nothing was done."` | sound |
| Right after that, the person was ... / Right after that, the bio ... / Right after that, the report was ... / Right after that, it was not there any more. | past observation | no (`shown` only) | sound (760, 435: past tense, never contradicts a newer page) |
| When it was read, the report was ... / When it was read, the bio ... | past observation | no (`shown` only) | sound (pre-question reads, past tense, never contradicts a newer page) |
| The person no longer has an account. | fact, for good | no (`shown` only) | sound |
| What is true now cannot be read. Look again before doing anything. | fact, advice | no (`shown` only) | sound |

## Codes and the lost phone (`menu.ts`)

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| A code was made. / A linked code was made. | fact | yes | sound |
| The old account is closed. (before each sentence on the code) | fact, for good | yes | sound (781: separate `shown`/`kept` entries prevent doubling on first page) |
| No code was made. / Busy. No code was made. Try again. / It did not work. No code was made. | fact | yes | sound |
| It is not known whether a code was made; nobody can see it. Make a new one. | fact, advice | yes | sound (766 is backlog) |
| No code could be made now. Look the handle up again in Somebody lost their phone. | fact, advice | yes | sound |
| This person has had another account since. No code was made. Look the handle up again. | fact, advice | yes | sound (763 is backlog) |
| That account is suspended or banned. / That person still has a living account. / That account is not there any more. | state | only the part on the code | sound (781: each sentence once) |
| A colleague has closed this account meanwhile. / The person has deleted this account. | event, for good | yes | sound |
| That account is already closed. | state, for good | only `"Nothing was done."` and the way on | sound |
| That account changed meanwhile. Nothing was done. | fact | yes | sound |
| INVITATION_REQUIRED is off ... Nothing was done. | setting | only `"Nothing was done."` | sound |
| No account has that handle. | state | no | sound |
| That is your own account. No decision about it is made here. | state, rule | only the rule | sound (761: resets `onDecision("idle")` on own line so never doubled) |
| That account is suspended. / banned. / closed, and this person has a newer account ... | state | no | sound |

## Readings (`WORDS`) and the window

| Sentence | Kind | Kept | Judgement |
|---|---|---|---|
| Not read. | fact | yes | sound (782: test distinguishes first vs declined report by text) |
| Busy. Try again. / It could not be read. Nothing is shown. | fact | yes | sound (767 is backlog) |
| Only the report could not be shown. | fact | yes | sound (785: both decision and `"Only the report could not be shown."` stay together across Enters via `notice.kept`) |
| That report is not there any more. | event, for good | no | sound |
| That report is about you. It cannot be read here. | state | only `"It cannot be read here."` | sound |
| **Your account is gone. Nothing could be read. Start the command again.** | **both** | **yes** | **backlog 783 (untouched)** |
| **Window is too narrow ...** | **state** | **yes in plain code** | **backlog 784 (untouched)** |
| Press Enter to read the page again. (`terminal.ts`) | advice | no | sound |
