# K3n: the staff command says no less and nothing twice (T-053, T-055)

**Starts only after the user's yes to question 68, and only after the Opus review of `27db3829` is in.** Its confirmed points are
added to this page by the orchestrator, so that one pass repairs both lists.

Branch `agent/T-053-k3n-both-lists` from `27db3829ac580eaf7a052962ecf2da227924b48d`. Files: `services/backend/src/staff/**` only.
Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, `k3m-brief.md` (the one rule), and the
Astra result in `k3m-s/` (`t053.json`, `t055.json`, `audit.md`, `REPLAY.md`). Five-line read-back first, then wait for my go.

## The cause

K3m sorted whole sentences into "how it is now" (shown once) and "what happened" (kept). Three sentences hold both kinds, or are
said by two places. So this is not a new rule: it is the same rule, applied to the parts of a sentence.

## Points

| Id | What must be true afterwards |
|---|---|
| F-T-053-780 (MAJOR) | A closing for a lost phone whose answer was lost: "no code was made" is a fact about this command. It stays with "It is not known whether it was closed." on every page until the first list or decision that ends the notice, also when nothing can be read. The status of the account does not stay. It must be said once on each page, not twice. |
| F-T-053-781 | After a closing and a refused code (person has a new living or barred account), the first page says each sentence once, like the pages after it. |
| F-T-055-435 (MAJOR, older) | "Now the bio has other text." and the bio drawn on the same page never contradict each other. Either the sentence goes and the page that was just read shows the bio, or it is said as what was seen before. Choose the first unless something speaks against it. |
| F-T-053-785 | A decision stays beside "could not be shown" for as long as that failure is shown. |
| F-T-053-782 | Tests only: after "no" to another report the test tells the two reports apart by their text. |
| Fault gaps | Tests only: "lost retry guidance" and "extra opening on Enter" in `k3m-s/mutations.mjs` (`lostRetry`, `openOnEnter`) turn a test red. |

Backlog, do not touch: 751 (rest), 783, 784.

## How it is proven (D-549)

1. First commit: reproductions as red tests, from `k3m-s/loops.probe.test.ts` ("lost closing reply then failed reads", "after close
   living", "after close barred", "bio changes between refusal and first report redraw", "preserve fail once", "preserve unsure").
2. Then the repair. The same tests are green unchanged. Older tests are not changed without my yes.
3. A table of ALL sentences that can be kept, with what each says: a fact of this command, or how things are. No sentence holds both.
   This table is part of the result, because three passes each found one more sentence.
4. Planted faults one by one, file cache off, each proven loaded: at least one for each row above.

Own database `yaarian_k3n_test` on 127.0.0.1, dropped by its full name. No whole staff suite: I run it. Push only your own branch.
