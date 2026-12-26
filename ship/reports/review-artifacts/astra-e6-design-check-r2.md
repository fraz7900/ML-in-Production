# Astra design check, round 2: the job that erases a deleted account (T-052 E6)

Read `astra-common.md` beside this file first (rules for commands; the parts about slices and heads do not apply here). This is a check of a DESIGN before any code; the job destroys data for good. Round 1 (another Astra reviewer) failed it: F-T-052-356 to 375 in `data/reviews/t052-e6-design-astra-r1.json`, answers and scripts in `T-052/astra-e6/`. The author has written revision 2, smaller after decisions of the orchestrator.

**Read** (main checkout, read only): `T-052/e6-design.md` (revision 2, with a table of the 20 findings at its end), `T-052/e6-design-r2-brief.md` (what the orchestrator decided, and which gap is accepted), D-532 and D-537 in `ship/decisions.md`; the server at `15a85acf` (your folder is in my message: `git switch --detach 15a85acf`, `npm run build:shared` in `projects/yaarian`); K3c1 (linked codes, closing at a person's wish) at `43c8b1d5` and T-055 b1 (bio, opener) at `6296d1a4`, only to see what new columns and paths come.

**What is wanted:** a verdict PASS or FAIL for revision 2 as a basis for building: the status of the 20 old findings, one by one (`fixed`, `open`, `deferred` with your view whether that is right), and new findings F-T-052-426 to 445, in `data/t052-e6-design-astra-r2.json` (`file` the design, `line` its line). A BLOCKER or MAJOR is something that would erase or show what it must not, leave behind what was promised to go, bring back what was closed, or make a later slice impossible. What can be settled inside a slice by its builder and tests is MINOR: say in which slice. Statements in your own test database `yaarian_astra_e6r2_test` are possible (ask me for each command; you drop it by its full name). No probes that kill connections or processes (D-518).

**Look longest at**
1. The assumption that nothing new is written between two people after the closing of one: every route and job that writes, also K3c1 and the bio, also at the same moment as the closing.
2. `accounts.used`, filled by the step that takes the evidence away, for both people: each order with a registration, a replacement, a linked code, a second erasing.
3. The journal: COMMIT, then the file is flushed, then the answer. What stands in it after a crash at each point, after a full disk, a folder that is not writable, two processes; how the running number and the deployment's id are checked; what the refusal to start can and cannot see (the author names a blind spot: the folder restored together with the database).
4. The command after a restore: its order, a second run, a run that is broken off, an account that is barred, replaced, linked anew after the backup; what a restore brings back that this command does not repair, and whether the README says so.
5. The 28 days in every route, before locks; the clock set back; what the person who stays can still report.
6. The profile first, the room last: is anything counted as finished that is not?
7. The slices and the list "before the first person outside is let in": complete, in the right order, small enough? What would you test by hand once with a real backup?

Short answers. Finish with the verdict, the old findings in a table, the new ones in one line each, your answers, what you did not check.
