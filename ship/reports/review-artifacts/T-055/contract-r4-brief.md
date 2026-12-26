# The shared bio rules and the answer to an acceptance (contract T-055, `43390d9d..HEAD` of `agent/T-055-0-contract`)

For a fresh Opus (O) and a fresh Astra (S). You wrote none of it; the orchestrator did. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. **Read** `docs/review-protocol.md` (a DELTA review), `ship/decisions.md` D-534, D-536, D-544 (43), D-549, and in `data/reviews/` `t055-0-astra-r1.json`, `t055-0-opus-r3.json`, `t055-app-astra-r1.json` (153). Reproductions: `T-055/astra-a14/`. CRITICAL: `packages/shared/**`.

| Points | What was done |
|---|---|
| F-T-055-141 (MAJOR) | IP addresses, v4 and v6, also behind a word or in brackets |
| 142 (MAJOR) | every currency sign becomes one before NFKD |
| 143 | rows of digits that touch |
| 96, 97 | degrees count as one plain letter; an ending with a path only in all small or all capital letters |
| 98 | sessions "2019-23", short dates, full hours, "24/7", 1,500,000 and 1000000 |
| 99 | `chai. com`, `Chai.Me` and `chai.it` at the end, `.fm`, `.mx`, a sign after the stroke, drawn signs between digits. NOT done: "insta @ name", black ringed digits, the Chinese zero (the head of `bio.ts` names what is not stopped) |
| 153 (MAJOR), first part | `FriendRequestAnswer`: accepting answers with the new `Friendship`. The server and the app follow in slices of their own, so 153 stays open as a whole |

**Look hardest at**
1. Honest people refused: write at least 150 sentences as people of the first languages write them (degrees, studies, hours, ages, prices, scores, verses, versions), also in Urdu, Hindi, Arabic and Punjabi. A wrongly refused one is a finding with its sentence.
2. Openly written ways past the rules that the head of the file promises to stop, in any script, with any sign between the digits; what the new honest forms let through ("2019-23, 2024-56" is a number hidden behind years, which is named as not stopped: is the hole larger than before, and is it worth it?).
3. The rules run in the app on Android (Hermes) and on the server (Node): do they give the same answer? Some patterns are built with `new RegExp` and `\p{..}`; the app's build changes only patterns that stand in the text.
4. Time for the longest text (320 units), for every pattern.
5. `FriendRequestAnswer`: is every state possible that the server can be in (a question that a later version does not know, a friend whose account ends in the same moment)? What does an app of today do with the new field, and an app of tomorrow with a server of today? Does it tell anything that the list of friendships does not?
6. Planted faults of your own in every new line, each proven loaded.

**Rules:** your folder is in my message; `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`. Tests of `packages/shared`, typecheck, lint; no database, no container, no full run. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch in `data/contract-r4-<who>/`, left until I have copied it. The repository is public.
Result: `data/t055-0-opus-r4.json` / `data/t055-0-astra-r2.json`, form as in `data/reviews/`, status `open`, `fixed`, `regressed`, `decision` null. New ids O: F-T-055-231 to 245, S: F-T-055-246 to 260. No read-back; finish with one verdict, each old point and each new finding in one line, and what you did not verify.
