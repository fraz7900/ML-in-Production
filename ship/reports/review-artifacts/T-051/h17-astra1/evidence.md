# PR 283, reviewer A, 2026-12-30

Head 4b0a024d635af76e6a41503f131f6d924c97bf80 against e5edc854b0bd4542192155bc422583b19969728e. No tracked changes. Commands below use slot B, run one at a time. Real scripts require a terminal, Docker access and the original local t051-h9a image. Both use project yaarian-set-rev14-a, ports 27600–27603, in-memory Compose override, disposable private settings and exact-name cleanup. They refuse pre-existing objects with the test names. Probe containers have explicit project-prefixed names.

## F-T-051-1421

Run from worktree root under the same reservations.

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/h17-review/other.py

H17 point 5 removes one wrong image from consideration. H6 rebuild A3 requires identical bytes under one filename and B protects the record of other used containers. README line 31 requires a new filename for changed contents. Base line 33 only removed the mark in the case below.

1. A manual start by backend tag before switching to the command applied right/048_review.sql. That server is stopped. Its container is its only evidence of use. A different historical image has a started mark and an unreadable migration listing. Neither image needs a live tag for this case.
2. Deploy of the alternative image stops at image_not_read for the historical image. Step 1 shows identical lists of 47 file names ending in 048_review.sql. The alternative file creates review_wrong instead of review_right.
3. Control, removing only the damaged mark and retaining the unrelated container, returned exit 1, migration_changed: 048_review.sql differs between h17-rev-a-wrong and h17-rev-a-right. Nothing was changed.
4. Restore exactly the historical mark. Perform server stop backend, server rm -f backend and remove that mark again. Deploy of the identical alternative now returned exit 0, ready: h17-rev-a-wrong. Its container was healthy. The two to_regclass results were review_right|, so review_wrong did not exist. No database rollback took place.
5. This is an effect of the new instructions. The script cannot infer what the removed container ran. Limit manual container removal to the excluded image. The simulated control and result in checks.ts give migration_changed and forbidden sha256:y respectively.

## Intended recovery and operator walkthrough

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/h17-review/real.py

The wrong image was live, marked and in the exited container. Before intervention, migration_changed named both tags. The real table matched right. After the README commands only the two intended names were untagged. Deploy returned 0, status 0 (healthy yes, ready yes, chosen right, wrong still refused), repeat deploy 0 running already. The 47 migration rows, right table and both backend tags remained. Inventory was empty after cleanup of both scenarios. The zero-byte /run/lock/yaarian-set-rev14-a-command.lock remains.

- Steps 1 and 2 leave service unchanged with a fresh spare name. File names alone do not verify bytes. A backend tag is a name only. The warning about proof applies to live and started tags. Record IDs before assigning names. Do not reuse the replacement name.
- Stopping and removing the backend loses automatic recovery. The database service is separate. In the intended case either remaining project tag still blocks the conflicting deploy. Once both are gone, retry deploy directly. Do not use server up to bridge the gap. An absent tag fails, an incomplete version fails, a different compatible version can start. An incorrect existing mark ID can discard another version's evidence. Never remove a last tag without verifying the retained name. No destructive typo was executed.
- Step 5 is a continuing rollback restriction, including after an interruption. The old migration_unknown case remains possible if no counting image provides the file. The exit-1 claim has the exception in 1422. The backend README's specific rollback restrictions still apply. The general manual route stops on non-rule faults and the original damaged-image circular reference is gone.

## Tests

From projects/yaarian with slot B, the table passed 126/126. Scripts tsc --noEmit, ESLint on scripts/server-command.test.ts and bash -n passed. From services/backend, migration-back.test.ts passed 2/2. No full suite. The sandbox denied tsx IPC and a synchronous fake executable, so the table and targeted probes were run with approved access.

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h17-review/faults.py

Each focused control passed and its mutation failed. Cases 1–4 use the prior four substitutions for ignored mark failure, unchecked failed shutdown, lost unknown exit and missing lock wait. Case 5 always blames the target when another image fails. Case 6 omits marked history. Seven further checks completed, including the counterexamples logged in result.json. Generated rows.mts is the sixth mutant. Regenerate with faults.py at the reviewed head. No existing row lost an assertion. Both manual setups preserve the other histories for conflict checks. The real damaged-serving case belongs to reviewer O.
