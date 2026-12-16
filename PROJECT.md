# trial-ml: shared rules for every agent (Claude and Codex)

This is an ML product repo. These rules override any global instruction about `.ai-handoff.md` or mem0.

## Roles and models (Paseo agent profiles)
- Orchestrator: profile `design-opus` (Claude Opus 5.5, high). Plans, writes task specs, delegates, verifies, accepts or rejects.
- Implementation: profile `impl-sol` (Codex GPT-6.2-Sol, high) by default; `impl-sonnet` (Claude Sonnet 5.5, high) for Claude-side work.
- Design decisions and codebase evaluation: profile `design-astra` (GPT-6.3-Astra, high).
- All review, adversarial review, debugging and important test/edge-case design: profile `review-astra` (GPT-6.3-Astra, high), always a fresh agent.
Pick these profiles with the Paseo `list_profiles` tool before launching agents.

## Handoff protocol
- Every task has a spec in `tasks/T-NNN.md`, created by the orchestrator with `shipctl task new`.
- Workers run in their own worktree on branch `agent/T-NNN-<slug>` and may launch subagents for specialised sub-tasks.
- Workers end every task with `shipctl report T-NNN --status done|blocked ...` as their last step. That writes `ship/reports/T-NNN.json`.
- Workers never edit `ship/status.json`, never write `.ai-handoff.md` or mem0, and never merge their own branch.
- Only the orchestrator runs `shipctl task`, `sync`, `accept`, `reject`, `block` and `handoff`, and only it merges.
- The orchestrator never trusts a report: it re-runs the acceptance tests and gets a `review-astra` review before `accept`.

## Approvals
- Agents may approve each other's harmless requests (reading, editing, running tests, committing on a task branch, Paseo tools).
- Never approve a request to delete files or install packages: escalate it to the human.

## Checks
- Run tests with `python3 -m pytest -q`.
