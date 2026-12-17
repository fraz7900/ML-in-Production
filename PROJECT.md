# ML in Production: shared rules for every agent (Claude and Codex)

This is an ML product repo. These rules override any global instruction about `.ai-handoff.md` or mem0.

## Roles and seats (Paseo agent profiles; all at high thinking)
Seat policy set by the human on 2026-12-16. Pick profiles with the Paseo `list_profiles` tool before launching agents.
1. Orchestrator: `design-opus-claude2` (Opus 5.5). It writes ONLY architecture specs, shared-interface locks (e.g. the `@yaarian/shared` Zod contracts), dependency manifests, PROJECT.md rules and final shipctl checks. It never writes screens, endpoints or boilerplate. It also handles delegation and acceptance.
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

## yaarian
`projects/yaarian/` (brand: Yaarian) is a friends-first app with consent-gated 1-on-1 voice calls. It is NOT a random or anonymous chat app (Apple Guideline 1.2 since 6 Feb 2026; Google Child Safety Standards). It is a TypeScript npm-workspaces monorepo (Node 24, see `.nvmrc`):
- `packages/shared` (`@yaarian/shared`): Zod contracts and pure rule functions for registration, profiles and discovery, friend requests, chat, call consent, calls and LiveKit room tokens, safety (block and report), push payloads and WebSocket events.
- `services/backend` (`@yaarian/backend`): Fastify, Postgres (`pg`), Redis (`ioredis`) and `livekit-server-sdk`.
- `apps/mobile` (`@yaarian/mobile`): Expo SDK 58 with a Custom Dev Client and `@livekit/react-native`.
- `infra/docker-compose.yml`: local-only Postgres, Redis and LiveKit `--dev`, all bound to 127.0.0.1.
- `DEPENDENCIES.md`: the single dependency manifest. Every version is pinned exactly. Adding or bumping a package needs an orchestrator-reviewed PR, and the install needs the human (see Approvals).

Product rules (encoded in `@yaarian/shared`; every implementer must keep them):
- Accounts are persistent and pseudonymous: an opaque account id plus a chosen handle. Accounts are 18+ only (`declaredAdult`), record the accepted terms version, and carry an `ageAssurance` status. Accounts can be suspended and banned.
- No random or anonymous path anywhere: no matchmaking queue, no roulette, no "talk to someone now". Discovery is filtered browsing by interests and languages, followed by an explicit friend request.
- No on-demand pairing of strangers anywhere, including future Swap Sessions. Swap Sessions (a later milestone) run only between accepted, warmed-up, call-enabled friends; the AI partner is the instant option for someone with no friend available. No endpoint or event may pair non-friends.
- No messages before a friend request is accepted. Only friends can chat.
- Friend requests carry only a fixed prompt, no free text; contact details are allowed in chat between accepted friends (contact-swap warning planned for Milestone 2).
- Consent ladder: Discoverable -> Requested -> Friends (text) -> Warmed up -> Call-enabled -> Ringing/in call. A friendship is warmed up when both sides have sent at least `WARMUP_MIN_MESSAGES_EACH` messages (default 5) OR it is at least `WARMUP_MIN_AGE_HOURS` old (default 24) and each side has sent at least one message (`friendshipWarmedUp`). Before warm-up the server refuses call consent (`not_warmed_up`). Thresholds are server configuration and hypotheses to test.
- Call consent is private and mutual per friend. A user never sees the friend's toggle unless both are on, and revoking is silent. There is also a global receive-calls switch and quiet hours.
- A call rings, must be accepted, and expires after `CALL_RING_TIMEOUT_SECONDS` (default 60 s, configurable up to 120 s). A LiveKit token is issued only when `roomTokenEligibility` passes: accepted call, friends, warmed up, mutual consent, not blocked, not suspended, both declared 18+. All media goes through LiveKit, never peer-to-peer.
- Report and block are available on profile, chat and call. A block removes the friendship and the consent, ends any call, and stops new requests.
- No call audio is recorded. Reports are retained for `REPORT_RETENTION_DAYS` (default 30), except reports flagged `preserved` (escalated to law enforcement or NCMEC), which are kept at least 365 days and never auto-deleted.
- VoIP push is used only for an eligible call ring. Everything else uses ordinary push.

Rules:
- Standing approval (human, 2026-12-16): the orchestrator may approve `npm ci` from the committed `projects/yaarian/package-lock.json` in a task or review worktree without asking, as long as no new package is added and the lockfile is unchanged. Any `npm install <pkg>`, dependency addition or lockfile change still goes to the human.
- Interface lock: `packages/shared/**` changes only through the orchestrator, plus a `review-astra-codex-personal` review (and `second-review-opus-claude2`, since the area is critical). Implementers who need a contract change stop and ask; they do not edit it.
- Privacy: no email, phone, real name, IP, device or location data in any client-visible payload, token, participant identity, display name, metadata or log line. All contract objects are strict, so unknown keys are rejected. The backend logger must not record the request IP.
- Critical paths (in `ship/critical_paths.txt`): `packages/shared/**`, plus `services/backend/src/{auth,rooms,calls,consent,safety}/**`.
- Checks, run from `projects/yaarian/` after `npm ci`: `npm run typecheck`, `npm run lint`, `npm run test:m1`. Bring the stack up with `docker compose -f infra/docker-compose.yml up -d`. The repo-wide gate `bash scripts/check.sh` must still pass; it skips `projects/` for pytest, coverage and mypy, and skips `node_modules/` and `package-lock.json` for ruff and pre-commit.
- Task ids stay `T-NNN` with branches `agent/T-NNN-<slug>`. Milestone labels (e.g. `M1-A`) go in the task title.
