# ML in Production: shared rules for every agent (Claude and Codex)

This is an ML product repo. These rules override any global instruction about `.ai-handoff.md` or mem0.

## Roles and models (Paseo agent profiles; all at high thinking)
- Orchestrator: `design-opus-claude2` (Opus 5.5). Design, architecture, analysis, task specs, delegation, acceptance. claude2 may also implement with `impl-sonnet-claude2` (Sonnet 5.5).
- Claude implementation: `impl-sonnet-<account>` (Sonnet 5.5) on claude-default, claude2..claude5. For design or hard coding decisions they consult `design-opus-<same account>` (Opus 5.5) instead of deciding.
- Codex implementation: `impl-sol-<account>` (GPT-6.2-Sol); Codex design and codebase evaluation: `design-astra-<account>` (GPT-6.3-Astra).
- All review, adversarial review, debugging and important test/edge-case design: `review-astra-<account>` (GPT-6.3-Astra), always a fresh agent with no authoring context.
- Codex account order: codex-academic, codex-personal, then codex-work (low credits).
Pick profiles with the Paseo `list_profiles` tool before launching agents.

## Handoff protocol
- Every task has a spec in `tasks/T-NNN.md`, created by the orchestrator with `shipctl task new`.
- Workers run in their own worktree on branch `agent/T-NNN-<slug>` and may launch subagents for specialised sub-tasks.
- Workers end every task with `shipctl report T-NNN --status done|blocked ...` as their last step. That writes `ship/reports/T-NNN.json`.
- Workers never edit `ship/status.json`, never write `.ai-handoff.md` or mem0, and never merge their own branch.
- Only the orchestrator runs `shipctl task`, `sync`, `accept`, `reject`, `block` and `handoff`, and only it merges.
- The orchestrator never trusts a report: it re-runs the acceptance tests and gets a `review-astra` review before `accept`.
- Cross-family second review: when GPT-6.2-Sol (`impl-sol-*`) wrote a change that touches a critical area (data loading, splits, leakage checks, metrics or evaluation code, anything that produces a reported number, `ship/` tooling), a `review-astra` PASS is not enough. Also launch a fresh Opus reviewer with a `design-opus-<account>` profile on a Claude account other than claude2, giving it only the spec, the diff and the test commands. Accept only if both pass; a disagreement goes to the human.

## Approvals
- Agents may approve each other's harmless requests (reading, editing, running tests, committing on a task branch, Paseo tools).
- Never approve a request to delete files or install packages: escalate it to the human.

## Large files (5 TB Google Drive, frazahmed79@gmail.com)
- Never commit data, checkpoints or large results; `data/` is gitignored.
- Push with `shipctl store push PATH`, fetch with `shipctl store pull PATH`; check with `shipctl store verify`.
- Cite the `ship/storage.json` entry (path and sha256) in reports for any result that depends on a stored file.
- Keep anything agents must read (specs, rules, design notes, results ledger) in this repo, not on Drive.

## GPUs (Colab Pro, frazahme@andrew.cmu.edu)
- Use only `shipctl gpu` for Colab work, and follow the colab-long-runs skill: timing run first, then `shipctl gpu plan`.
- SHORT runs need no approval; MEDIUM and LONG need the orchestrator's `shipctl gpu approve`; VERY LONG needs the human.
- Never approve a VERY LONG run as an agent. Stop after two failed runs and report.

## Checks
- Run tests with `python3 -m pytest -q`.

## CI
- Every agent PR must pass the `check` workflow.
- Run `bash scripts/check.sh` locally before `shipctl report`. The orchestrator runs it again before `shipctl accept`.
- Mark GPU tests `gpu` and run them only via `shipctl gpu`.

## Review gate

A PR that changes a critical path in `ship/critical_paths.txt` or a Git submodule needs recorded reviews.
The orchestrator commits review records on `main` as `ship/reviews/T-NNN.<k>.json` using the format in `tasks/T-007.md`.
After pushing the records, trigger a fresh `review-gate` check with a PR edit so it uses the updated base SHA.
The gate code, workflow and critical-path policy are themselves critical.
Merging `main` into a PR invalidates its approvals and requires a fresh review.
Absence of a `review-gate` run is never approval.
The gate is advisory for private repositories on the free plan.
