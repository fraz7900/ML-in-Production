# K3n: the staff command says no less and nothing twice (T-053, T-055)

**Approved by the user (question 68, D-575).** The Opus review of `27db3829` is in (T-053.62 FAIL, T-055.41 PASS); its confirmed
points are in the table below, so that one pass repairs both lists.

Branch `agent/T-053-k3n-both-lists` from `27db3829ac580eaf7a052962ecf2da227924b48d`. Files: `services/backend/src/staff/**` only.
Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, `k3m-brief.md` (the one rule), and the
Astra result in `k3m-s/` (`t053.json`, `t055.json`, `audit.md`, `REPLAY.md`), the Opus result in `k3m-o/` (`sentences.md`, the
table of every sentence; `REPLAY.md`) and `data/reviews/t053-k3m-opus.json`. Five-line read-back first, then wait for my go.

## The cause

K3m sorted whole sentences into "how it is now" (shown once) and "what happened" (kept). Three sentences hold both kinds, or are
said by two places. So this is not a new rule: it is the same rule, applied to the parts of a sentence.

## Points

| Id | What must be true afterwards |
|---|---|
| F-T-053-780 (MAJOR) | A closing for a lost phone whose answer was lost: "no code was made" is a fact about this command. It stays with "It is not known whether it was closed." on every page until the first list or decision that ends the notice, also when nothing can be read. The status of the account does not stay. It must be said once on each page, not twice. |
| F-T-053-781 | After a closing and a refused code (person has a new living or barred account, or the account is gone), the first page says each sentence once, like the pages after it. |
| F-T-053-761 | `menu.ts` about 461: after a lift, choosing the own line says each sentence once. |
| F-T-055-435 and F-T-053-760 (both MAJOR, older, one cause) | A sentence from one reading never contradicts the page or list from the next reading. See "The words" below. |
| F-T-053-785 | A decision stays beside "could not be shown" for as long as that failure is shown; also "It is not known whether it was done." |
| F-T-053-782 | Tests only: after "no" to another report the test tells the two reports apart by their text. |
| Fault gaps | Tests only: "lost retry guidance" and "extra opening on Enter" in `k3m-s/mutations.mjs` (`lostRetry`, `openOnEnter`) turn a test red. |

| F-T-053-768 (a), (b) | Tests only: (a) a test turns red when `close_account` disappears from "Earlier decisions" (`report.ts` about 82). (b) A test turns red when a refused code is told as "not known". |

Backlog, do not touch: 751 (rest), 762 to 767, 768 (c), 783, 784.

## The words (orchestrator's decision for 435 and 760)

Every sentence that tells how things are after a decision says what was SEEN, in the past tense. So no newer page can contradict it.
This holds for `stateLine` and for the hand-made "Now ..." lines in `decisions.ts` (about 289, 334, 356):

- "Right after that, the person was suspended." (banned, active, closed)
- "Right after that, the bio had other text." / "... the bio was empty."
- "Right after that, the report was preserved. It was not closed." and so on; "Right after that, it was not there any more."
- "The person no longer has an account." may stay: it is true for good.

These sentences stay in `shown` only, never in `kept`. For 780 the sentence is split: the status of the account as above (shown),
"No code was made." and the way on (kept). Where nothing was done before the reading, choose words that are true there
("When it was read, ..."), and name each place in your result. The confirmation pages ("The person is suspended now.") stay.

About 12 assertions in older tests name "Now the ..." (k3k-repro, k3m-rule, decisions, k3j-repro, bio, k3l-fresh). You may change ONLY
these words there. Everything else each of them asks for stays. List every changed line, old and new.

## How it is proven (D-549)

1. First commit: reproductions as red tests, from `k3m-s/loops.probe.test.ts` ("lost closing reply then failed reads", "after close
   living", "after close barred", "bio changes between refusal and first report redraw", "preserve fail once", "preserve unsure"), and
   from the Opus probes for 760 and 761. A reproduction asks that page and sentence do not contradict each other and that no fact is
   lost or doubled; it does not ask for one exact wording, so that it can stay unchanged.
2. Then the repair. The same tests are green unchanged. Older tests: only the words named above.
3. `k3m-o/sentences.md` brought up to date as `k3n-build/sentences.md`: every sentence that can be shown or kept, and what it is. Apart
   from 783 and 784, none holds both kinds.
4. Planted faults one by one, file cache off, each proven loaded: at least one for each row above.

Own database `yaarian_k3n_test` on 127.0.0.1, dropped by its full name. No whole staff suite: I run it. Push only your own branch.
