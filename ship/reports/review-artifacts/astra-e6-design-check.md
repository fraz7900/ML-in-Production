# Astra design check: the job that erases a deleted account (T-052 E6)

Read `astra-common.md` beside this file first (rules for commands; the parts about slices and heads do not apply here). This is a check of a DESIGN before any code. The job will destroy people's data for good, so a mistake here cannot be repaired later.

**Read** (main checkout, read only): the design `T-052/e6-design.md`; its brief `T-052/e6-design-brief.md` (ten points fixed by the orchestrator); what an Astra colleague wrote about it, `T-052/astra-a2/answers.md` sections 2 to 5; the server at `ea314bd8` (your folder is in my message: `git switch --detach ea314bd8`, `npm run build:shared` in `projects/yaarian`); in `ship/decisions.md` D-001, D-345, D-498, D-504 to D-506, D-509, D-515, D-521, D-530, D-532; `T-053/k3c-brief.md` (linked codes, closing at a person's wish).

**What is wanted:** a verdict PASS or FAIL for the design as a basis for building, with findings F-T-052-356 to 380 in `data/t052-e6-design-astra-r1.json` (form as in `astra-common.md`; `file` is the design, `line` its line). A BLOCKER or MAJOR here is something that would erase or show what it must not, leave behind what was promised to go, or make a later slice impossible. For each one say what to change in the design. You may try statements in a test database of your own, `yaarian_astra_e6_test` (ask me for each command; drop it by its full name). No probes that kill connections or processes (D-518).

**Questions**
1. Section 3, table by table against the migrations 001 to 038 and every route that writes: is anything about a person missing, in the wrong column, or kept without need? Is anything erased that protects a living person?
2. Section 4, the rule of 28 days for everybody: does it really hide on the day of the erasing whether it was a deletion, a block or a suspension? Look for the routes, counters, orders, cursors, limits and pushes that the design does not name. Is the price right (after a block, an old message can be reported for 28 days, the person for ever)?
3. The orders: a report, a block, a lift, a linked code, a registration, a preserved report, a room that settles late, a second deletion, staff reading, each at every step of the job.
4. Section 8, the restore: find the way in which an erased or deleted person comes back all the same. What about a database that is moved, a list that is cut in the middle of a line, two servers, a clock that was wrong, a backup older than the first list?
5. Section 6 and 11: can the job say "finished" although something is left? Can the tests be green although it erases too much? What would you add to the model test, which another author will write?
6. The slices: is the order right; which two would you not build side by side; what must stand before the first person outside is let in, and is that really only E6a and E6b?
7. Which of the four questions to the user (section 13) is asked wrongly, or hides a consequence that a person without technical knowledge should hear?

**Designed but not tried by the author, so look there longest:** the rule of 28 days (can any route other than a report or a block still write something between a living person and a closed account?), the start after a restore (the order of its steps, the cases in which the start is refused), and the order of erasing in section 3 (the consents were moved before the calls to fit the lock order; the measured script did it the other way round).

Short answers. Finish with the verdict, the findings in one line each, your answers, what you did not check.
