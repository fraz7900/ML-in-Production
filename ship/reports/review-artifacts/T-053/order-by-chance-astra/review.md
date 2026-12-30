# T-053 order-by-chance, Astra

Run from the worktree root at 71d9801f328878090fec1924f03c862745c3e4aa with the existing dependencies, shared build and local Postgres/Redis. Scripts use the assigned database yaarian_t053oca_test. Run bash data/t053-oc-a/head.sh for the ordinary suite, bash data/t053-oc-a/force.sh for both revisions and bash data/t053-oc-a/boundary.sh for F-T-053-975. Read the Vitest results in each log, since the forced scripts continue after expected failures. After all runs use bash data/t053-oc-a/drop.sh to clean up only the assigned database.

The base 5684ee421df4dd9a392de56174b325bd024cfaf5 differs only in the three test files. force.config.mjs loads those Git blobs in memory before Vitest transforms them. A per-schema BEFORE INSERT trigger stamps the pair at T and T minus the selected step, keeping the report retention duration intact. The trigger's clock is independent of any subsequent UPDATE. A test mock supplies valid ordered IDs for the target kind. No system clock or tracked file changes.

| Run | Staff decline | Profile evidence | F7 L blocks |
| --- | --- | --- | --- |
| base tie | not_asked instead of about_you | null first | second message first |
| head tie | pass | pass | pass |
| base 2000 ms back | not_asked instead of about_you | null first | second message first |
| head 2000 ms back | pass | null first | pass |

The unforced head passed 33/33. No existing expectation was removed or relaxed.

- Staff uses an isolated schema, no maintenance timers (app.ts 406), and sequential awaits, including the array at truth.test.ts 192. The route inserts one fresh ID per successful POST (safety/routes.ts 119-127), even for a repeated pair. Older IDs disappearing would not enter the difference. Zero or multiple additions fail the helper.
- Only the final bio case writes reports. At line 138 there is one report. The case deletes the profile rows before its unrelated chat assertion. Its expected snapshot values remain strict.
- F7 warm-up uses sender counts and friendship age (migration 020). The message time determines order in chat.ts and batch selection in chat-step.ts, where both messages fit in one batch. End times determine eligibility in ended.ts. Report retention starts at report creation. Evidence reads the adjusted value exactly and the story ages messages and evidence together. The restored wire view and unrelated chat snapshots are taken after the adjustment. No product defect demonstrated.
