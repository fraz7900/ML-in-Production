# ML in Production: shared rules for every agent (Claude and Codex)

This is an ML product repo. These rules override any global instruction about `.ai-handoff.md` or mem0.

## Roles (all at high thinking)
The exact Paseo profile for each role, and the seat assignments, are in `PROJECT.local.md` in the main checkout (local only, not in git). The orchestrator reads it before launching agents.
1. Orchestrator (Opus): writes ONLY architecture specs, shared-interface locks (e.g. the `@yaarian/shared` Zod contracts), dependency manifests, PROJECT.md rules and final shipctl checks. It never writes screens, endpoints or boilerplate. It also handles delegation and acceptance.
2. Claude implementers (Sonnet), with a warm spare seat, and a design consultant (Opus). Implementers consult the design consultant on design or hard coding decisions instead of deciding them. When an implementer seat hits its usage cap, the orchestrator reassigns its open branch to the spare and hands it back afterwards.
3. Codex seats never mix models. Sol implementers (GPT-6.2-Sol). ALL Astra work (GPT-6.3-Astra: review, adversarial review, debugging, important test and edge-case design, design and codebase evaluation) runs on the Astra reviewer and Astra designer seats.
4. Copilot takes boilerplate (CI YAML, fixtures, PrivacyInfo.xcprivacy, migrations, config scaffolding) and overflow. It never designs or reviews.
5. Reviews: every PR gets a fresh Astra reviewer adversarial review (always a fresh agent with no authoring context). CRITICAL PRs (anything touching `ship/critical_paths.txt` globs) also get a fresh Opus second reviewer review. Reviews follow `docs/review-protocol.md` (see "Reviews" below). The orchestrator records every verdict with `shipctl review record`.
6. Antigravity (Gemini; human decision D-234, 2026-12-21, superseding the limits in D-231): same autonomy as Claude and Codex agents. The orchestrator uses Antigravity fully for design and implementation, preferring it for new work while the Gemini quota lasts. Four Paseo profiles on the `antigravity` provider: `design-carbon-agy` (Gemini Carbon: the most critical design decisions and core architecture, answered as a decision memo with ONE recommended option; it advises, and the orchestrator or the human decides), `design-neon-agy` (Gemini Neon: other design and whole-codebase analysis), `impl-helium-agy` (Gemini Helium: any implementation task, critical paths included, with the same Opus and Astra reviews as any other implementer) and `review-neon-agy` (Neon: a fresh-agent review that stays ADVISORY). Rules:
   - A Neon review does NOT count as the Opus or the Astra record the merge rule needs. Its findings use the same rubric and IDs and are dispositioned like any other finding, but it never replaces either record.
   - All four profiles run in Paseo mode `default`, never `full-access`. Commands and edits inside the worktree run without a prompt; deletions and system installs ask; risky forms are denied by the local Antigravity settings. They follow the Approvals and Dependencies sections below like every other agent.
   - These agents also receive the Paseo MCP tools. They may use only the read-only ones (`list_agents`, `get_agent_status`, `get_agent_activity`) and never launch, message, approve or kill agents or use their built-in subagent or swarm tools; only the orchestrator launches agents.
   - Placement: one Neon pass per PR at the expected-final head, before Astra, so the one Astra seat runs once per head. Quota is a Gemini 5-hour and weekly pool plus a separate pool for Claude and GPT models on the same plan; the orchestrator checks `agy usage` before launching and stops at 90% of a window.
   - Shadow trial: Neon re-reviews already-merged PRs and the results (catches, misses, false positives against the Opus and Astra findings) are logged in `ship/antigravity-shadow.md`. Promoting Neon to a counted reviewer is a human decision and a separate PROJECT.md change.

## Reviews (human decision 2026-12-18; full text in `docs/review-protocol.md`)
- Lessons (human decision 2026-12-21): before you review, design or implement, every agent (any model) reads the checklist, Part D, of `docs/lessons.md`; designers also read Part E and implementers Part C. It is a dated digest of past reviews and decisions. `PROJECT.md`, `docs/review-protocol.md` and later `D-NNN` decisions win over it.
- PRs are small: one slice, about 400 changed lines at most (lockfiles and generated files excluded), at most one critical area; larger work is a stack of PRs.
- One severity rubric: BLOCKER needs a named `PROJECT.md` rule or `docs/threat-model.md` trust boundary AND a saved reproduction; MAJOR needs a broken acceptance criterion or documented behaviour AND a reproduction; everything else is MINOR.
- Every finding has a stable ID `F-<task>-<n>`, a class (new, regression, pre-existing, out-of-diff) and a cause tag (`[missing context]` or `[ordinary mistake]`, D-283; the tag never changes the gate). Only open BLOCKER/MAJOR findings of class new or regression fail the gate; pre-existing and out-of-diff findings go to the backlog.
- Reviewers save each reproduction under `ship/reports/review-artifacts/<task>/`, never only in `/tmp`. In a fix pass the implementer first commits those reproductions as failing tests, and may not weaken or delete existing tests.
- Round 1 is a full review; round 2 is a delta review of the fix commits against the round-1 IDs. After round 2, anything still open or disputed goes to the human as one numbered question. No third full fix pass.
- Task specs are short, list planned slices and acceptance tests, and do not change after the task starts; each fix pass gets its own brief `tasks/T-NNN.fixN.md`.

## Handoff protocol
- Every task has a spec in `tasks/T-NNN.md`, created by the orchestrator with `shipctl task new`.
- Project map (human, D-283): `docs/project-map.md` is the one page that shows what each task is part of. Every brief links to it, and every new agent reads it after this file and before it starts. It decides nothing: `PROJECT.md` and the decision log win over it. The orchestrator updates it when a feature changes stage.
- Read-back (human, D-283): each new build, fix or review agent first answers in five lines and stops: the goal; the larger feature; what it must not touch; what depends on its work; what it does not know. The orchestrator corrects the brief or says go, within one turn (`docs/review-protocol.md` section 8).
- Workers run in their own worktree on branch `agent/T-NNN-<slug>` and may launch subagents for specialised sub-tasks.
- Workers end every task with `shipctl report T-NNN --status done|blocked ...` as their last step. That writes `ship/reports/T-NNN.json`.
- Workers never edit `ship/status.json`, never write `.ai-handoff.md` or mem0, and never merge their own branch.
- Only the orchestrator runs `shipctl task`, `sync`, `accept`, `reject`, `block` and `handoff`.
- Protected main (human, 2026-12-18): nobody pushes to `main` directly, force-pushes or deletes it. The repository is private, and GitHub enforces this through the ruleset `protect-main` (D-571). Agents keep the rule themselves too: name your own branch in every push command. Every change lands through a PR whose required checks (`check (3.11)`, `check (3.12)`, `yaarian`) pass.
  1. The ship ledger (everything in `ship/` except `critical_paths.txt`) is no longer committed to `main`. It stays in the main checkout's `ship/` as the working copy that `shipctl` and agents use. After any ledger change the orchestrator publishes it with `bash scripts/ship_publish.sh "<message>"`, which commits it to the `ship-ledger` branch (worktree `~/projects/paseo-trial-ledger`). Point agents at published ledger files with `git show origin/ship-ledger:ship/<path>`, not `origin/main`.
  2. Task specs: the orchestrator opens a PR and may merge it itself once the required checks pass, ONLY if the PR changes nothing outside `tasks/**`.
  3. Code PRs (human, D-261): the standing merge rule, a script run by the operator, may merge a code PR. All of this must hold at the PR's current head: the newest Opus and the newest Astra record are PASS, no record is FAIL, the required checks are green, there are no conflicts, the PR is not a draft and not on the script's deny list, and it adds or bumps no package (see "Dependencies"). Otherwise the human merges. No agent merges a code PR itself.
  4. `PROJECT.md`, `AGENTS.md`, `CLAUDE.md`, `.github/**`, `scripts/**` and `ship/critical_paths.txt`: the human merges, also when a PR changes other files too. Put human decisions for `PROJECT.md` in a PR and tell the human it is waiting.
  5. CI minutes are limited while the repository is private (D-262, D-571): push when a slice is ready, plus the 30-minute work-in-progress save, and not after every small commit.
- The orchestrator never trusts a report: it re-runs the acceptance tests and gets a `review-astra` review before `accept`.
- Cross-family second review: when a Sol implementer wrote a change that touches a critical area (data loading, splits, leakage checks, metrics or evaluation code, anything that produces a reported number, `ship/` tooling), a `review-astra` PASS is not enough. Also launch a fresh Opus second reviewer, giving it only the spec, the diff and the test commands. Accept only if both pass; a disagreement is settled as in `docs/review-protocol.md` section 5, never by extra review rounds.
- Restart recovery (operator, 2026-12-17): if the host restarts or an agent is closed mid-task:
  1. The orchestrator first checks `paseo ls` and every task worktree (`git status`, `git log` vs origin) before relaunching anything.
  2. A killed worker or reviewer is relaunched fresh from the last PUSHED commit, with its original brief plus a note of what was lost (uncommitted edits, `/tmp` artifacts). Never trust unpushed worktree state.
  3. A review killed mid-run counts as not run: never as PASS or FAIL, and it does not consume a fix pass.
  4. Workers push WIP commits to their task branch at least every 30 minutes.

## Approvals
- Agents may approve each other's harmless requests (reading, editing, running tests, committing on a task branch, Paseo tools).
- Never approve a request to delete files: escalate it to the human.
- Never approve a request (including a Codex sandbox escalation) that writes outside the requesting agent's own worktree and `/tmp`, except `ship/reports/` in the main checkout: in particular `.git/hooks`, `.git/config`, `.git/info`, `ship/` ledger files, `~/.paseo-trial`, `~/.claude*`, `~/.codex*`, `~/.config` or `~/.local/bin`. Escalate it to the human. A worktree commit request is allowed only when the command is exactly a `git add` / `git commit` in that worktree.
- Agents never run `dcg allow-once <code>` (listing pending codes is fine) and never look for a way around a dcg block. They report the code and the exact command to the orchestrator, which asks the human.
  - One exception (human, D-162, 2026-12-20): when dcg blocks a shell command whose only effect is editing tracked source or test files inside the agent's own worktree, the agent may make the same edits with the Edit tool. It reports the dcg code and the command in its next message, and the orchestrator logs it. Never for git commands (checkout, reset, restore), deletions, writes outside the agent's worktree, or network or install commands: those still stop for the human.
  - The same holds (human, D-583, 2026-12-26) when the only effect of the blocked command is changing the agent's own temporary (untracked) files inside its own work folder, with the same limits and the same report. It does not cover a refusal by a permission rule of the agent's own session: that stops and is asked.

## Human decisions (human decision 2026-12-18)
- Decision log: `ship/decisions.md` (published to `ship-ledger` with the rest of the ledger). Every human decision gets an entry `D-NNN` with the date, who asked, the exact question and options as shown, the human's answer verbatim, the channel (direct answer in Paseo, or relayed by the operator with the operator's message quoted), and what it changes (tasks, findings, `PROJECT.md`). Only the orchestrator writes it; nothing is ever edited or removed, corrections are new entries.
- A decision that is not in the log does not exist. Specs, PRs, review records and `PROJECT.md` cite `D-NNN`; reviewers treat an uncited "human-approved" claim as unapproved.
- Questions to the human are numbered, stand on their own (no reference to earlier chat), offer options with a recommendation, and never bundle several decisions into one yes/no. Batch questions instead of interrupting; the human answers with numbers.
- Never block silently. When work needs the human, add the question to `ship/decisions.md` as `D-NNN (PENDING)`, publish the ledger, tell the operator, and continue with any work that does not depend on the answer. Ask with `AskUserQuestion` only when nothing else can proceed.
- Project dependency installs follow "Dependencies" below (autonomous, with guardrails, reported afterwards). System, global, tool, `cargo`, `conda`, `apt`, `sudo` and `pip install` requests are still escalated to the human.

## Dependencies (autonomous installs; human policy 2026-12-17)
Applies to the ML repo (Python, `uv`) and `projects/yaarian` (npm), for the orchestrator and implementation workers. Reviewers never add packages: they only run `npm ci` / `uv sync --frozen` from the committed lockfile.

An agent may add or bump a registry package in its own task worktree, without asking, when the task needs it. Rules:
- **Right tool:** `npm install --save-exact <pkg>@<exact version>` (from `projects/yaarian/`, or the workspace with `-w`) or `uv add '<pkg>==<exact version>'`. Never `pip install` into the project; that still needs the human.
- **Pins and lockfile:** exact versions only; `package-lock.json` / `uv.lock` change in the same PR. Never hand-edit a lockfile.
- **Registry only:** no git, URL, tarball, wheel-file or alternate-index dependencies, no global installs, no changes to `.npmrc` or `uv` index settings.
- **No install scripts, no young packages:** Paseo sets `NPM_CONFIG_IGNORE_SCRIPTS=true`, `NPM_CONFIG_MIN_RELEASE_AGE=14` (days) and `UV_NO_BUILD=1`. Do not override them. The PyPI age floor is a rule, not a setting (an `UV_EXCLUDE_NEWER` setting makes `uv lock --check` fail on the committed lockfile): before `uv add`, read the upload date of that exact version at `https://pypi.org/pypi/<pkg>/<version>/json` and require it to be at least 14 days old; put the date in the Dependency report. If a package needs a lifecycle script, a source build or a version younger than 14 days, stop and ask the human (`npm rebuild` still prompts).
- **Check before you add:** the name is exactly the intended package (no near-match of a popular one), it is actively maintained, its licence fits, `npm audit --omit=dev` / `uv` shows no high or critical advisory, and prefer fewer transitive dependencies. If a standard library or an already installed package does the job, use that.
- **Interface and critical paths:** a new package inside `packages/shared/**` or a critical path also needs the orchestrator's design approval in the task, before the install.
- **Report afterwards, in the same PR:**
  1. Add a `## Dependency report` section to the PR body with one row per package: ecosystem, name, exact version, why it is needed, publish date, maintainer count, licence, audit result, whether it declares install scripts, and the lockfile diff size (packages added/removed/changed, including transitive ones).
  2. Update `projects/yaarian/DEPENDENCIES.md` (npm) or `pyproject.toml` (Python) to match.
  3. The orchestrator lists every added or bumped package in its next message to the human.
- **Review and merge:** a PR that adds or bumps a package needs an Astra reviewer supply-chain review (PASS) before it can be accepted. The human still merges.
- **Still human-approved:** deletes, system packages (`apt`, `sudo`), global or tool installs (`uv tool install`, `cargo install`, `conda`), `pip install`, `npm rebuild`, and any package the checks above flag.
- Violations (a package added without a report, or with an overridden guard) are a BLOCKER in review.

## Temporary storage (operator decisions D-022 and D-035, 2026-12-19)
- `/tmp` is a shared 11 GB RAM disk. Never put package caches (`UV_CACHE_DIR`, npm/pnpm caches), review copies
  (`git archive` / checkouts with dependencies) or large `TMPDIR` contents there. Keep them in a git-ignored folder inside
  your own worktree: `<worktree>/data/<name>` or `<worktree>/.review-scratch`. If `/tmp` is truly the only option, keep at
  most one copy per agent.
- As the last step of every task or review, delete your own scratch with `agent-scratch-clean [--dry-run] PATH...`, run
  from your own worktree (never `rm -r`). It only deletes git-ignored, untracked paths under `data/<name>` or
  `.review-scratch` in that worktree. Exit 1 means something was refused: report the path, never work around it.
- Before launching more than two reviews or builds at once, the orchestrator checks `df -h /tmp` and keeps at least
  3 GB free.

## Large files (Google Drive; account in PROJECT.local.md)
- Never commit data, checkpoints or large results; `data/` is gitignored.
- Push with `shipctl store push PATH`, fetch with `shipctl store pull PATH`; check with `shipctl store verify`.
- Cite the `ship/storage.json` entry (path and sha256) in reports for any result that depends on a stored file.
- Keep anything agents must read (specs, rules, design notes, results ledger) in this repo, not on Drive.

## GPUs (Colab Pro; account in PROJECT.local.md)
- Use only `shipctl gpu` for Colab work, and follow the colab-long-runs skill: timing run first, then `shipctl gpu plan`.
- SHORT runs need no approval; MEDIUM and LONG need the orchestrator's `shipctl gpu approve`; VERY LONG needs the human.
- Never approve a VERY LONG run as an agent. Stop after two failed runs and report.

## Checks
- Run tests with `python3 -m pytest -q`.

## CI
- Every agent PR must pass the `check` workflow.
- Run `bash scripts/check.sh` locally before `shipctl report`. The orchestrator runs it again before `shipctl accept`.
- Mark GPU tests `gpu` and run them only via `shipctl gpu` (Colab) or, on this machine's local GPU, with `uv run --group gpu python3 -m pytest -m gpu ...` (human decision D-020, 2026-12-19): local runs use no units and need no approval, never run in CI, and their output goes in the task report.

## yaarian
`projects/yaarian/` (brand: Yaarian) is an app for language-speaking practice and friendship (D-247), with 1-on-1 voice calls that both people accept. It is NOT a random or anonymous chat app (Apple Guideline 1.2 since 6 Feb 2026; Google Child Safety Standards). It is a TypeScript npm-workspaces monorepo (Node 24, see `.nvmrc`):
- `packages/shared` (`@yaarian/shared`): Zod contracts and pure rule functions for registration, profiles and discovery, friend requests, chat, call consent, calls and LiveKit room tokens, safety (block and report), push payloads and WebSocket events.
- `services/backend` (`@yaarian/backend`): Fastify, Postgres (`pg`), Redis (`ioredis`) and `livekit-server-sdk`.
- `apps/mobile` (`@yaarian/mobile`): Expo SDK 58 with a Custom Dev Client and `@livekit/react-native`.
- `infra/docker-compose.yml`: local-only Postgres, Redis and LiveKit `--dev`, all bound to 127.0.0.1.
- `DEPENDENCIES.md`: the single dependency manifest. Every version is pinned exactly. Adding or bumping a package needs an orchestrator-reviewed PR; agents may run the install themselves under "Dependencies" and report afterwards.

Product rules (encoded in `@yaarian/shared`; every implementer must keep them):
- Accounts are persistent and pseudonymous: an opaque account id plus a chosen handle. Accounts are 18+ only (`declaredAdult`), record the accepted terms version, and carry an `ageAssurance` status. Accounts can be suspended and banned.
- No random or anonymous path anywhere: no matchmaking queue, no roulette, no partner picked by the server. Discovery is filtered browsing by interests and languages. A person always chooses a specific person, and that person must accept before anything starts.
- One-to-one calls have exactly three kinds (human, D-250). One function decides the rule for each kind, and an unknown kind is refused:
  - `friend`: accepted friends, warmed up, mutual private call consent, accepted ring. Unchanged by D-250.
  - `practice`: the caller picks a specific person and sends a request with a fixed prompt; that person accepts it.
  - `open` (open-to-talk): as `practice`, and the caller has three practice calls in good standing, and the other person is inside a time-limited availability window they switched on themselves, both at the request and when accepting. Availability permits a request, never a call.
- For `practice` and `open` calls:
  - Only the signed-in recipient can accept, and only a pending, unexpired, uncancelled request.
  - Accepting uses up the request for exactly one call, in one transaction that rechecks eligibility. The request's id, kind, caller and recipient are bound to that call and never change. A retry returns the same call only.
  - Nothing rings and no room token exists before acceptance. Requests use ordinary push.
  - A block in either direction, a suspension, or switching the feature off refuses new requests and ends live calls of that kind.
  - Requests are limited in number and easy to decline or leave. A person has at most one live call of any kind.
  - Ending a call permanently ends its authorization. Neither a request nor a call gives any right to chat.
- No Swap Sessions, group rooms or group chat yet: clubs get their own rule change before that work starts, and voice rooms hosted by members need legal advice first (D-250).
- No messages before a friend request is accepted. Only friends can chat.
- Friend requests carry only a fixed prompt, no free text; contact details are allowed in chat between accepted friends (contact-swap warning planned for Milestone 2).
- Consent ladder for `friend` calls: Discoverable -> Requested -> Friends (text) -> Warmed up -> Call-enabled -> Ringing/in call. A friendship is warmed up when both sides have sent at least `WARMUP_MIN_MESSAGES_EACH` messages (default 5) OR it is at least `WARMUP_MIN_AGE_HOURS` old (default 24) and each side has sent at least one message (`friendshipWarmedUp`). Before warm-up the server refuses call consent (`not_warmed_up`). Thresholds are server configuration and hypotheses to test.
- Call consent for `friend` calls is private and mutual per friend. A user never sees the friend's toggle unless both are on, and revoking is silent. There is also a global receive-calls switch and quiet hours.
- A `friend` call rings, must be accepted, and expires after `CALL_RING_TIMEOUT_SECONDS` (default 60 s, configurable up to 120 s). A LiveKit token is issued only when the rule for that call's kind passes, and always: an accepted live call, one of its two participants, not blocked, not suspended, both declared 18+. For `friend` calls (`roomTokenEligibility`) also: friends, warmed up, mutual consent. All media goes through LiveKit, never peer-to-peer.
- Report and block are available on profile, chat and call. A block removes the friendship and the consent, ends any call, and stops new requests.
- No call audio is recorded. Reports are retained for `REPORT_RETENTION_DAYS` (default 30), except reports flagged `preserved` (escalated to law enforcement or NCMEC), which are kept at least 365 days and never auto-deleted.
- VoIP push is used only for an eligible call ring. Everything else uses ordinary push.

Rules:
- Standing approval (human, 2026-12-16): the orchestrator may approve `npm ci` from the committed `projects/yaarian/package-lock.json` in a task or review worktree without asking, as long as no new package is added and the lockfile is unchanged. Superseded for dependency additions by "Dependencies" below (human, 2026-12-17).
- LiveKit room-token exception (human, 2026-12-17): the LiveKit client SDK sends the per-call room JWT as `access_token` in its `wss://` signaling URL, plus LiveKit's own platform field. That is allowed ONLY for that short-lived (TTL <= 60 s), single-call room JWT, over `wss://` only. Our own session token stays in the `Authorization` header or the WebSocket subprotocol and never in a URL. Backend and LiveKit logs must redact `access_token`.
- Local-development LiveKit signaling (human, 2026-12-17): `ws://` on a loopback host (`127.0.0.1`, `localhost`, `[::1]`) is allowed ONLY for local development and tests (the compose LiveKit speaks only `ws://`). Production and staging always require `wss://` with a DNS hostname. Backend and mobile config validation enforce this per deployment environment, with a test that rejects `ws://` outside development and test.
- Accepted limitation: media termination (human, D-004, 2026-12-18; replaces the 2026-12-17 "media access during a LiveKit outage" text and its T-009 option A widening, which assumed token expiry bounds media access; see D-001):
  - Facts: on self-hosted LiveKit a room token's expiry only governs the first connection. LiveKit refreshes tokens for connected clients, removing a participant does not invalidate their token, and token revocation exists only on LiveKit Cloud. LiveKit v1.14.1 was measured admitting a first connection about 59 s after signed expiry.
  - What the backend does: it does not rely on token expiry. It checks every LiveKit join (participant-joined webhook) and removes any participant whose call has ended or who is no longer eligible (blocked, suspended, or refused by the rule for that call's kind; for `friend` calls that includes no longer friends and consent withdrawn), and it deletes the rooms of ended or blocked calls. Uncertain room provisioning and cleanup records are kept until reconciled and are never settled on a timer (D-001); cleanups that stay pending raise the fixed-code `room_cleanup_stuck` alert, and the backend README documents the operator recovery. Room tokens stay short-lived (TTL clamped to 1-60 s).
  - The accepted gap: the check and cleanup work only while LiveKit's control plane and the webhook are reachable. There is NO hard limit during a LiveKit outage: an already-issued token may join or rejoin, and connected audio may continue, until LiveKit is reachable again and the check or cleanup succeeds. In every case the app of the person who ends the call or blocks stops its own microphone and leaves the room at once.
  - Measured numbers: T-019 records the measured first-connection, reconnect and already-connected-audio removal times in the backend README.
  - Revisit before beta with those measured numbers, including whether staging and production move to LiveKit Cloud with token revocation. Nothing else is relaxed.
- Accepted limitation: M1 delivery model (human, 2026-12-18): Milestone 1 runs a SINGLE backend instance. WebSocket events and pushes are best-effort hints, not a durable log: a delivery can be dropped (with a fixed-code `delivery_dropped` warning) or lost on restart, and clients must resync state over REST on (re)connect and on foreground. A durable transactional outbox with cursor replay is deferred to a pre-beta task (T-017). Cross-device CallSettings writes are last-writer-wins until T-014 adds field-level or conditional writes.
- iOS camera purpose string (human, 2026-12-17): keep a truthful neutral `NSCameraUsageDescription` (the calling library references camera APIs; Yaarian never uses the camera) and never request camera access at runtime. An audio-only native build is a later option.
- Native Android builds (human, D-013 and D-014, 2026-12-18): every agent Gradle build passes `-Pandroid.builder.sdkDownload=false`, so Gradle can never download or install SDK components. A missing component is reported to the human, who installs it. The human-approved local toolchain is JDK 17 and the Android SDK under the user's home (see `apps/mobile/docs/native-build.md`), including CMake 3.22.1 (auto-installed once by Gradle, then approved) and build-tools 36.0.0 and 37.0.0.
- Consent privacy gate (human, D-143, 2026-12-20): T-029 (remove account-row lock coupling between friends;
  F-T-028-2044, F-T-028-2081) MUST be merged before the consent toggle is mounted or the Call button is switched on.
  Until then a friend's concurrent write can change a viewer's request outcome or timing; both switches stay off.
- Interface lock: `packages/shared/**` changes only through the orchestrator, plus an Astra reviewer review (and an Opus second reviewer review, since the area is critical). Implementers who need a contract change stop and ask; they do not edit it.
- Privacy: no email, phone, real name, IP, device or location data in any client-visible payload, token, participant identity, display name, metadata or log line. All contract objects are strict, so unknown keys are rejected: the server checks every request and every reply it sends strictly, and its tests stay strict. One exception, on the app side only (D-260): the app may ignore unknown keys in server replies and events, so that an installed app keeps working when the server adds a field. It drops them, and never stores, shows or logs them. The backend logger must not record the request IP. One exception (D-544): the bio, at most 160 letters on the profile card, is the person's own words, and what they write about themselves there is shown as they wrote it. The app asks them to leave out their full name and where they live; app and server refuse links, addresses and phone numbers in it; it can be reported and staff can empty it; and it stands in no log line, push or token.
- Critical paths (in `ship/critical_paths.txt`): `packages/shared/**`, plus `services/backend/src/{auth,rooms,calls,consent,safety,talk,staff,files,recoder}/**`.
- Checks, run from `projects/yaarian/` after `npm ci`: `npm run typecheck`, `npm run lint`, `npm run test:m1`. Bring the stack up with `docker compose -f infra/docker-compose.yml up -d`. The repo-wide gate `bash scripts/check.sh` must still pass; it skips `projects/` for pytest, coverage and mypy, and skips `node_modules/` and `package-lock.json` for ruff and pre-commit.
- Task ids stay `T-NNN` with branches `agent/T-NNN-<slug>`. Milestone labels (e.g. `M1-A`) go in the task title.
