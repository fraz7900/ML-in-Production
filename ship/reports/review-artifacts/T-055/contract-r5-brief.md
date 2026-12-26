# The shared bio rules and the answer to an acceptance, second delta (contract T-055, `18fa131e..52d340eb` of `agent/T-055-0-contract`)

For a fresh Opus (O) and later a fresh Astra (S; S reviews `43390d9d..52d340eb` and answers the old points 141, 142 and 153 too). You wrote none of it; the orchestrator did. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. **Read** `docs/review-protocol.md` (a DELTA review), `ship/decisions.md` D-534, D-536, D-544 (43), D-549, `data/reviews/t055-0-opus-r4.json`, and its brief `T-055/contract-r4-brief.md` next to this one (background only). Reproductions: `T-055/contract-r4-opus/`; my own runs with them: `T-055/contract-r5-author/`. CRITICAL: `packages/shared/**`.

| Point | What was done |
|---|---|
| F-T-055-231 (MAJOR) | A number cut into hours, short dates, verses or round numbers: those things are honest only while all of them together, with the rest, have fewer than ten digits. Hours with round minutes and full years do not count. Accepted price: "Free 10-12, 14-16, 18-20" is refused |
| 232 | an IP address behind a word and a point, or between words with colons |
| 233 | "B.Sc.IT", "Eat.Sleep.Live", "Dad::2 kids", years with any sign between |
| 234 | lakhs, 12,500,000, 1250000, the Arabic comma, verses up to three digits, "B.COM". Left out on purpose: "4-4-2, 4-3-3", ages of many children, "Node.js/React", "B.com", "1.2.3.4" |
| 235 | tests for the faults that went unnoticed; the list of degrees is down to the one that is needed ("Com"); two forms became one |
| 236 | the opener must be the question of the same request, asked by its sender; the order (server first, then the app) stands at `FriendRequestAnswer` |
| 153 | open as a whole until the slices of the server and the app |

One older example of mine in `contracts.test.ts` had a hello with the opener of a question. The new rule refuses that, so the example is a question now. Say whether that hides anything.

**Look hardest at**
1. 231: is any mobile number of ten digits or more still easy to write openly? Try every honest form alone and mixed, any sign, any script, and random numbers. What remains by intent stands in the head of `bio.ts`: a short number under ten digits, and numbers behind years or round hours. Is that sentence true?
2. Honest sentences that passed at `18fa131e` and are refused now: run `honest.mjs` for both commits and add 60 of your own (hours, prices, scores, verses, dates; also Urdu, Hindi, Arabic).
3. 236: does a real server answer ever break the new rule? Look at how the server makes the opener from the request (`services/backend/src/friends.ts`, branch `agent/T-051-j4b-server-in`), also for a prompt with a language or an interest in it.
4. Planted faults, each proven loaded. **I did not plant faults in the new lines** (yearsAny, round hours, verse, lakh, round numbers, the two counts, the three repairs of the IPv6 word, the three parts of the opener rule); of the 40 old ones that still fit, all are noticed. Please do the new ones.
5. The same answer in Hermes and in Node; the time for the longest text.

**Rules:** your folder is in my message; `git switch --detach 52d340eb`, `npm run build:shared` in `projects/yaarian`. Tests of `packages/shared`, typecheck, lint; no database, no container, no full run. Short plain commands: no heredoc, no `sed`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; write scripts with the Write tool; a dcg block is reported and not walked around. Slow commands: split what is independent and run it side by side, at most 3 workers; your own scripts about a minute. No fetch, install, push or pull request; no tracked file stays changed. Scratch in `data/contract-r5-<who>/`, also every cache, left until I have copied it. The repository is public.
Result: `data/t055-0-opus-r5.json` / `data/t055-0-astra-r2.json`, form as in `data/reviews/`, status `open`, `fixed`, `regressed`, `decision` null. New ids O: F-T-055-261 to 275, S: F-T-055-246 to 260. No read-back; finish with one verdict, each old point and each new finding in one line, and what you did not verify.
