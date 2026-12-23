# Review protocol (human decision, 2026-12-18)

Why: T-008, T-009 and T-010 needed 6, 9 and 5 reviews. Each fresh full review of a large diff found new issues, the two
reviewers disagreed on severity, reviewer reproductions lived in `/tmp` and were lost, and stop rules were reopened.
Published evidence points the same way: reviewers agree on whether a defect is real but not on graded severity, and
review quality falls sharply above a few hundred changed lines. This protocol makes reviews converge.

## 1. Size and slicing

- One behavioural slice per PR. Target at most about 400 changed lines, not counting lockfiles and generated files.
- At most one critical area per PR (see `ship/critical_paths.txt` and `docs/threat-model.md`).
- Larger work is a stack of PRs, each reviewable on its own, merged in order. A task spec lists its planned slices.
- A PR that grows past about 600 changed lines is split before review, not after.

## 2. Severity rubric (the only scale reviewers use)

- **BLOCKER**: breaks a named rule in `PROJECT.md` (product, privacy, consent ladder) or a trust boundary in
  `docs/threat-model.md`, AND comes with a reproducible failing test (or an exact reproduction script) that the
  reviewer saved under `ship/reports/review-artifacts/<task>/`.
- **MAJOR**: a real defect in the changed code that breaks the task's written acceptance criteria or a documented
  behaviour, with a reproduction.
- **MINOR**: everything else: hardening ideas, style, unlikely edge cases, missing nice-to-have tests.
- No reproduction means at most MINOR. A finding without a rule, boundary or acceptance criterion to point at is
  at most MINOR.

## 3. Finding classes and the gate

Every finding has a stable ID `F-<task>-<n>` (e.g. `F-T-010-3`) that never changes across rounds, and a class:

- **new**: introduced by this PR.
- **regression**: worked on the base commit, broken by this PR.
- **pre-existing**: already present on the base commit. Never gates; goes to the backlog.
- **out-of-diff**: in code this PR does not touch. Never gates; goes to the backlog.

Every finding, whatever its class, also has a cause tag (human, D-283), written as the first words of its evidence:

- **[missing context]**: the author could not have known it from the brief and the files the brief names.
- **[ordinary mistake]**: the author had what was needed to get it right.

The tag says where to improve (the brief and the project map, or the work and its tests). It stays with the ID across rounds
and never changes the severity, the class, the status or the gate. The orchestrator reports the counts by module now and then.

The gate is computed, not voted: **PASS** if no finding is BLOCKER or MAJOR, class new or regression, and still
open. The reviewer's own verdict is recorded next to it; a mismatch is flagged for the orchestrator.

## 4. Rounds

1. **Round 1, full review** of the PR against the spec, by a fresh reviewer. Findings with IDs, severity, class,
   file:line, evidence, and the saved reproduction path.
2. **Fix pass**: before changing code, the implementer commits each BLOCKER and MAJOR reproduction as a failing test
   in the repo (copied from `ship/reports/review-artifacts/`). The implementer may not delete or weaken existing
   tests or reviewer tests; any change to them is listed and justified in the PR body.
3. **Round 2, delta review** by a fresh reviewer: it gets the round-1 findings and the diff since the last reviewed
   commit only. It marks each ID fixed / not-fixed / regressed and may raise new findings only inside that delta.
4. **Cap**: after round 2, any remaining open gating finding, or a severity disagreement between reviewers, goes to
   the human as ONE numbered question with options (accept as a documented limitation, one narrowly scoped extra
   pass, split the PR, or stop). There is no third full fix pass; repeated failure in one area means re-slicing or a
   design task (as T-010 became T-018).

## 5. Two reviewers

- Critical paths get both an Astra reviewer and an Opus second reviewer; other PRs get one Astra reviewer.
- Both use the same rubric and IDs. When they disagree on severity, the finding with a saved failing test and a
  named rule wins; otherwise the disagreement goes into the round-2 human question. Extra review rounds are never
  used to settle a disagreement.

## 6. Recording

- The orchestrator records every review with `shipctl review record --findings <file>` in the structured format
  (summary + findings list with id, severity, class, status, file, line, title, evidence, test, decision) and checks
  open findings with `shipctl review findings T-NNN`.
- Deferred findings must cite the human decision ID (`D-NNN`) that deferred them.
- Each merged PR's body states the number of review rounds and fix passes it took.

## 7. Specs

- A task spec is short (aim for under about 150 lines), lists acceptance tests and planned slices, and does not
  change after the task starts.
- A fix pass gets its own short brief `tasks/T-NNN.fixN.md` listing the finding IDs to fix; appending fix-pass
  sections to the original spec is not allowed.

## 8. Read-back (human, D-283)

Every brief links to `docs/project-map.md`. A new build, fix or review agent reads the brief, the map and the files the brief
names, then answers with exactly five lines and stops:

1. The goal of this work.
2. The larger feature it belongs to.
3. What it must not touch.
4. What depends on it.
5. What it does not know.

The orchestrator answers within one turn: it corrects a wrong line, fills the gaps of line 5 where it can, or says go. If a
line was wrong because of the brief, it corrects the brief too, never the task spec (section 7). An implementer that goes on
with its own work does not repeat the read-back. Round 2 needs a fresh reviewer (section 4), who does the read-back.
