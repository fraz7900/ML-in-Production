# App fixes after the second reviewer's group A6 (F-T-053-351, 352, 361; F-T-048-421, 422, 425, 441, 442, 447, 448)

The second reviewer (Astra) passed five of seven slices and failed two, each on one point that nobody had seen: T-053 S2a (351) and T-048 S5a4 (441). Results in the main checkout: `data/reviews/t053-s2a-astra-r1.json`, `t053-s2a3-`, `t048-s5a1-`, `t048-s5a4-`, `t048-s5b-astra-r1.json`; reproductions with a real React and `README.md` (every path on which a sign-in is erased or replaced) in `ship/reports/review-artifacts/T-048/astra-a6/`.

**Two slices, two branches, one after the other**, from `f6128ce2` (the joined version; the server lies there too, you change only the app). The first commit of each: the reproductions as red tests.

## A6a: `agent/T-048-a6a-late-answers`
1. **351 (MAJOR):** after a suspension nothing of the closed session asks the server again, whatever answer or socket frame still comes: an accepted friend request whose answer was held, a `block.applied` that was queued. The guard belongs to ONE place (the session's scope or its pinned client: a request of a closed generation is not sent), not to each screen; the one status question of the suspended screen, the renewal, the sign-out and the deletion stay possible. The same for a session that has ended by our 401, a sign-out and a deletion: show for each that nothing goes out afterwards.
2. **441 (MAJOR):** three failed connections in a row lead to one check that was SENT after the third failure. An attempt that was out before does not count: one more follows it, never two at once. No check is lost, no loop: at most one for each three failures.
3. **352:** after refused connections and a renewal that succeeds, the app also asks for the status once, so a suspended person is told although the first status question was lost.
4. **442:** phones that lost the server at the same moment do not ask again at the same moment: a random part (named constant, the source of chance from outside for the tests) in the waiting times of the socket and of the due renewal; the first check after the third failure stays quick.

## A6b: `agent/T-048-a6b-saved-sign-in`
1. **421, 422:** a saved sign-in or a clean-up mark that cannot be read is never deleted silently. An unreadable sign-in leads to today's "This phone can't open your account right now" with its two steps; a mark that cannot be read erases nothing by itself. Old forms that are supported today stay supported; an additional unknown field is ignored, not fatal.
2. **361:** on the suspended screen "Cancel" and "Yes, sign out" of one drawing: the first tap counts, as on the other questions; the yes counts only for the account and state it was asked about.
3. **447:** a sentence with a specific advice needs the matching status too (409 taken, 403 refused, 429 wait); else the general one.
4. **448:** a registration that never gets an answer ends after a limit (a named constant; the server's own limit is 5 seconds) with "We couldn't reach Yaarian. Please try again.", or the wording that stands there today for no answer; a late 201 after that is not lost: the next try replaces the unused account by itself, show it with a test.
5. **425:** the sentence after a sign-out that the server did not confirm: friends can go on seeing the profile, others may find it for up to a year. Short, simple words; tell me your sentence.

**Not built:** 423 (Expo's Android store reports a success although the disk refused it: a known limit, one sentence in `docs/client-sync.md`), 424 (two `error` words in one body).

At most 350 lines each with tests; count before the last ones; past 420 stop with the cut. App only. Checks, commands and the way to finish as in `T-052/e9-brief.md`: files only with your write or edit tool, no heredoc; the full app run once at each head; the older tests that hold today's behaviour on purpose change in a commit that says why. Texts `data/pr-t048-a6a-body.md`, `data/pr-t048-a6b-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
