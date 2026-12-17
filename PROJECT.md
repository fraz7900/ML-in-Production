# ML in Production: shared rules for every agent (Claude and Codex)

This is an ML product repo. These rules override any global instruction about `.ai-handoff.md` or mem0.

## Roles and seats (Paseo agent profiles; all at high thinking)
Seat policy set by the human on 2026-12-16. Pick profiles with the Paseo `list_profiles` tool before launching agents.
1. Orchestrator: `design-opus-claude2` (Opus 5.5). It writes ONLY architecture specs, shared-interface locks (e.g. the `@wakie/shared` Zod contracts), dependency manifests, PROJECT.md rules and final shipctl checks. It never writes screens, endpoints or boilerplate. It also handles delegation and acceptance.
2. Active Claude implementers: `impl-sonnet-claude-default`, `impl-sonnet-claude3`, `impl-sonnet-claude4` (Sonnet 5.5). claude5 is the warm spare (`impl-sonnet-claude5`) and the design consultant (`design-opus-claude5`, Opus 5.5). Implementers consult `design-opus-claude5` on design or hard coding decisions instead of deciding them. When an active account hits its 5-hour cap (check `paseo usage` or the ML Ship dashboard), the orchestrator reassigns its open branch to the spare and hands it back afterwards.
3. Codex seats never mix models. Sol implementation (GPT-6.2-Sol) runs on `impl-sol-codex-work` and `impl-sol-codex-academic`. ALL Astra work (GPT-6.3-Astra: review, adversarial review, debugging, important test and edge-case design, design and codebase evaluation) runs on codex-personal: `review-astra-codex-personal` and `design-astra-codex-personal`.
4. Copilot (`impl-sonnet-copilot`) takes boilerplate (CI YAML, fixtures, PrivacyInfo.xcprivacy, migrations, config scaffolding) and overflow. It never designs or reviews.
5. Reviews: every PR gets a fresh `review-astra-codex-personal` adversarial review (always a fresh agent with no authoring context). CRITICAL PRs (anything touching `ship/critical_paths.txt` globs) also get a fresh `second-review-opus-claude2` review. The orchestrator records every verdict with `shipctl review record`.

## Handoff protocol
- Every task has a spec in `tasks/T-NNN.md`, created by the orchestrator with `shipctl task new`.
- Workers run in their own worktree on branch `agent/T-NNN-<slug>` and may launch subagents for specialised sub-tasks.
- Workers end every task with `shipctl report T-NNN --status done|blocked ...` as their last step. That writes `ship/reports/T-NNN.json`.
- Workers never edit `ship/status.json`, never write `.ai-handoff.md` or mem0, and never merge their own branch.
- Only the orchestrator runs `shipctl task`, `sync`, `accept`, `reject`, `block` and `handoff`, and only it merges.
- The orchestrator never trusts a report: it re-runs the acceptance tests and gets a `review-astra` review before `accept`.
- Cross-family second review: when GPT-6.2-Sol (`impl-sol-*`) wrote a change that touches a critical area (data loading, splits, leakage checks, metrics or evaluation code, anything that produces a reported number, `ship/` tooling), a `review-astra` PASS is not enough. Also launch a fresh Opus reviewer (`second-review-opus-claude2`), giving it only the spec, the diff and the test commands. Accept only if both pass; a disagreement goes to the human.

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

## wakie-voice
`projects/wakie-voice/` is an anonymous, voice-first, 1-on-1 social discovery app. It is a TypeScript npm-workspaces monorepo (Node 24, see `.nvmrc`):
- `packages/shared` (`@wakie/shared`): Zod contracts for anonymous auth, LiveKit room tokens and WebSocket signaling.
- `services/backend` (`@wakie/backend`): Fastify, Postgres (`pg`), Redis (`ioredis`) and `livekit-server-sdk`.
- `apps/mobile` (`@wakie/mobile`): Expo SDK 58 with a Custom Dev Client and `@livekit/react-native`.
- `infra/docker-compose.yml`: local-only Postgres, Redis and LiveKit `--dev`, all bound to 127.0.0.1.
- `DEPENDENCIES.md`: the single dependency manifest. Every version is pinned exactly. Adding or bumping a package needs an orchestrator-reviewed PR, and the install needs the human (see Approvals).

Rules:
- Interface lock: `packages/shared/**` changes only through the orchestrator, plus a `review-astra-codex-personal` review (and `second-review-opus-claude2`, since the area is critical). Implementers who need a contract change stop and ask; they do not edit it.
- Privacy: no email, phone, IP, device or location data in any token, participant identity, display name, metadata, log line or contract. All contract objects are strict, so unknown keys are rejected.
- Critical paths (in `ship/critical_paths.txt`): `packages/shared/**`, `services/backend/src/auth/**`, `services/backend/src/rooms/**`.
- Checks, run from `projects/wakie-voice/` after the approved install (`npm ci`): `npm run typecheck`, `npm run lint`, `npm run test:m1`. Bring the stack up with `docker compose -f infra/docker-compose.yml up -d`. The repo-wide gate `bash scripts/check.sh` must still pass; it skips `projects/` for pytest, coverage and mypy, and skips `node_modules/` and `package-lock.json` for ruff and pre-commit.
- Task ids stay `T-NNN` with branches `agent/T-NNN-<slug>`. Milestone labels (e.g. `M1-A`) go in the task title.
