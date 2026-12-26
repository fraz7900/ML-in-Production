# Astra A12: small server points (T-051 J3c) and two lines for the test database (D-505)

You are fresh and wrote none of it. J3c passed its first review (Opus). Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only.

| Slice | Diff | Read | New ids | Result file (in `data/` of your folder) |
|---|---|---|---|---|
| J3c | 15a85acf..5053212d | `T-051/j3c-brief.md`; `data/reviews/t051-j3c-opus-r1.json`, `t051-j3a-astra-r2.json`, `t051-j3b-astra-r2.json` | F-T-051-461 to 468 | `t051-j3c-astra-r1.json` |
| Database limits | fdbfc5f8..5d910d52 (two lines of `infra/docker-compose.yml`) | D-505 in `ship/decisions.md` | F-T-051-469, 470 | `t051-dblimits-astra-r1.json` |

Also `docs/review-protocol.md`, `docs/threat-model.md`.
**Look hardest at:** (1) placeholders: every way of writing the README's own placeholder in an env file that still starts the server (quotes, spaces, a comment, another case, two of them, a line break), and good secrets that are refused; (2) the 30 seconds for the sign-in to the events socket: what a stranger with many connections gains (slots, memory, the limits that count connections), and a stop that must end within the README's time; F-T-051-451 is known; (3) the guard of the closing and the check after the wait: a status, a code or a log word that is lost; (4) the self-check of the image: an image that belongs to another commit and passes; (5) the two compose lines: do they do what D-505 says with this compose version, and does a test or CI rely on the old values?

**Checks:** the touched tests of J3c, typecheck, faults of your own, each proven loaded. NO full run, no container, no image build. Own test database `yaarian_astra_a12_test` on 127.0.0.1, dropped by you by its full name; no probe that kills connections or processes; connections you open are your own, at most about 200, to a server that you started yourself on 127.0.0.1. One test run at a time, one worker: the computer is short of memory.
**Your folder** is in my message: `git switch --detach 5053212d`, `npm run build:shared` in `projects/yaarian`. Leave files that lie there. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/astra-a12/` at the root of your folder; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction; `line` one number, `decision` null, status `open`, `fixed`, `deferred`, `regressed`. No read-back: start, and finish with a verdict for each slice, findings in one line each, answers, what you did not verify.
