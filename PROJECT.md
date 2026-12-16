# trial-ml: shared rules for every agent (Claude and Codex)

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

## Checks
- Run tests with `python3 -m pytest -q`.
