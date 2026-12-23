# T-039: dress rehearsal of the phone test on this computer, everything real except the phones

Tomorrow or later a person connects two Android phones by USB, starts ONE command and follows the screen. Before that, the command runs here once with the real Docker, the real LiveKit, the real backend and database and the real Metro. Only the phones are a stand-in: a small program named `adb` that answers like two phones. You change nothing in the program; you run it, watch it, and report.

- **Folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus`, local branch `agent/T-039-phone-session` = the app screens (`81efe59c`) joined with the command (`6dc1b45e`). Packages installed, shared code built, the app file lies at `projects/yaarian/data/yaarian-debug.apk`.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4e-real-docker.md` (the earlier run of the LiveKit script alone: what was allowed, what was seen), `t039-s4-harness.md` section 3, `pr-t039-s4-2e-body.md` (the table for the person), `data/reviews/phone-command-opus-r3.json` and `phone-command-astra-r3.json` (known points), D-443 and D-445 in `ship/decisions.md`.

## First, without starting anything
1. Write down the state now: `docker ps -a` (names, ids, status), databases whose name begins with `yaarian_e2e_`, what listens on 3000, 5432, 6379, 8081, 17880, 17881, and whether `projects/yaarian/data/phone-call-test.json` exists.
2. The stand-in `adb` in `data/rehearsal/bin/adb` (a Node or Python file, executable). It answers `devices`, `getprop`, `date`, `reverse` (list, add with `--no-rebind`, remove; kept in a file), `pm list packages`, `install`, `am`, `force-stop`; and `shell curl …:3000/health` really asks the computer through the mapping that the command made. It notes every call with its time. No real `adb` is ever started: put the folder first in PATH only for your own runs, and check once that the command found the stand-in.
3. **Then tell me and wait for my word:** a long test run of others may still be going on.

## The runs (each: what the screen said, how long, what was left)
1. `--proof b` from the first line to "waiting for Ctrl-C". Time of each step. Then, while it waits:
   - Metro really builds the app's program: fetch the bundle that the installed app would ask for (Android, development, the address and the options from the launch link and Metro's own answer), once. Is it answered with 200 and complete, how long does the first build take, and is the test screen in it (its sentences "Phone test", "I hear the other side")? A person would otherwise stare at a red screen.
   - The backend answers through the mapped port as the app would ask it: `/health`, and the two-client pairing script, if it can be pointed at this backend without changing it.
   - LiveKit answers on 127.0.0.1:17880, and nothing listens on an address other than 127.0.0.1.
   - Ctrl-C (a signal to the group, as a terminal does). Everything stopped, both phones' mappings gone, the app closed, no database, no backend, no Metro and none of its child processes, LiveKit stopped, note says stopped.
2. A second start directly afterwards, to "waiting"; then `kill -9` on the command alone (a crash). Then `--stop`. What is left, what does the screen say?
3. Ctrl-C twice while LiveKit is starting; then `--stop`.
4. LiveKit started by hand with the script, then the command: it must refuse and leave it alone. Stop it by hand.
5. `--proof a` with one stand-in phone, only to "waiting", Ctrl-C.
6. The state as in "First, 1.": equal to the beginning, apart from what the report of the earlier run already names?

Two things to look at with a person's eyes: does each sentence on the screen say what to do next, and does anything on it, in the note or in the Metro log show a serial number, a token, a home path or an address beyond 127.0.0.1?

## Rules
- Allowed: the containers of the project `yaarian-phone-test`, only through the command and its script; the processes that your runs started; the ordinary stack (Postgres, Redis, LiveKit) is only used, never started, stopped or changed. No `docker rm`, no pull, no removal of anything. If a container, database or process of yours stays behind and the command's own `--stop` does not remove it, leave it and tell me its exact name.
- No phone, no real `adb`, nothing in Windows.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Scratch only in `data/rehearsal/` at the root of the folder; keep it until I have copied it. Report: `data/rehearsal/report.md`, a table as in `s4-4e-real-docker.md`, then "what a person will see" in order with the times, then what surprised you. Finish with a short message: would you hand it to a person now, and what must they be told?
