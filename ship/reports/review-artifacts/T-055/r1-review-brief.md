# Review: a short bio and a friend request with a question, contract and app (T-055), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. New for it: a bio of at most 160 letters on the profile card, and a friend request that carries one of ten ready-made questions, which stands on top of the chat after the acceptance. The contract is by the orchestrator, the app part by another model (Gemini). You wrote none of it. **The bio is the first free text that strangers read.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `docs/threat-model.md`, `PROJECT.md` ("yaarian"); D-345, D-529, D-534, D-535 in `ship/decisions.md`; `tasks/T-055.md`; the briefs `ship/reports/review-artifacts/T-055/b3-brief.md` (app) and `b1-b2-brief.md` (the server, being built now: not part of this review); the builder's texts `T-055/pr-t055-b3-body.md`, `pr-t055-b4-body.md` (claims to be checked); probes with the real React `T-048/a7g-opus-r1/` and `T-048/a7cd-opus-r1/` (READMEs there).
**Your folder** is in my message: `git switch --detach 9c3f2cbf`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| 0 contract (CRITICAL `packages/shared/**`) | 0d21de63..cbc54ab7 | F-T-055-1 to 15 | `data/t055-0-opus-r1.json` |
| b3 bio in the app | 33f847da..333bda0e (with the plain merge of cbc54ab7) | F-T-055-16 to 30 | `data/t055-b3-opus-r1.json` |
| b4 the question in the app | 333bda0e..9c3f2cbf | F-T-055-31 to 50 | `data/t055-b4-opus-r1.json` |

**Look hardest at**
1. **The rules for the bio (`bio.ts`):** what gets through that brings strangers together outside the app or fools a reader (look-alike letters, spelled numbers, emoji digits, other scripts, new top-level names, a handle of another app); what is refused that an honest person writes in English, Urdu, Hindi, Punjabi, Arabic, Persian, Chinese, with emoji, years, ages, prices, "24/7"? Name what the rules cannot stop, and say whether the sentence in the file's head is honest. Is the same text judged alike by Node on the server and by Hermes in the app (`normalize`, `\s`, `\b`, `u` flag, look at what Hermes lacks)? How long does the worst text take?
2. **Tidy or not:** can a text be tidy for the app and refused by the server, or the other way round; does the counter show what the rule counts?
3. **The contract as a promise:** old app with new server, new app with old server, for each new key and each new prompt id; `bio` missing, `null`, empty; `opener` for a hello, after an unfriending, with a wrong pair. Is anything in it that a server could misread?
4. **The ten questions:** simple, kind, for every culture, answerable, none that asks where or who somebody is or can hurt; none that reads badly from a stranger.
5. **Writing the bio:** no word is ever lost or stored elsewhere; "Edit your profile" never erases languages, interests or the bio (slow, failed, half loaded, two phones, coming back to the app in the middle, a cover on top); what a person sees who has a bio that today's rules refuse.
6. **Reading it:** never a link, never a second line that looks like the app's own words; screen reader; twice the letter size; in the search and on the profile; gone with the person.
7. **Asking and answering:** the same limits and sentences as any request; two taps, two phones, a request that crosses; the person who accepts lands in the right chat and nowhere else, whatever is late; the one who asked finds it; a request with a hello behaves as before; `voice_later` is not offered while calls are off.
8. **The opener:** right words for both sides, not a message, stays after a re-read, goes with the chat; an unknown prompt id anywhere (requests, friends, events) breaks nothing.
9. Every new screen drawn with the real React, and pressed. Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the shared tests, the touched app tests and their neighbours, typecheck, lint. No full app run (clean: 3725). At most 4 workers, one run at a time; others run tests too. Scratch only in `data/t055-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. No read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify.
