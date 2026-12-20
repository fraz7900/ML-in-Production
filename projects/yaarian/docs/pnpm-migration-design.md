# T-022 design note: Yaarian npm -> pnpm migration

Date: 2026-12-19. Author: Opus design consultant (fresh, Step 1 of D-026). Design only: nothing was installed or
configured. Read-only evidence: `npm view` (registry metadata), `gh api` (GitHub), `du`/`df`/`find` on this machine.
Tags: **[S]** sourced (quote and URL in "Sources"), **[M]** measured here today, **[A]** assumption that Step 2 must check.
Note: pnpm.io now documents pnpm 12. Its `/11.x/` pages also carry v12 notes, so each pnpm 11 setting below is
cross-checked against the v11.0.0/v11.1.0 release notes and must be confirmed with `pnpm config get` (guard script, section 6).

## 0. Recommendations in one screen

1. **pnpm 11.29.0** (published 2026-11-22T13:58Z, 27 days before today) [S P20], pinned in `packageManager` with its
   sha512. Not 12.x: see section 2.
2. **Isolated layout (pnpm default)** with `workspace:*` links. **Fallback: `nodeLinker: hoisted`**, which keeps the
   same shared store and about the same disk saving. Switch only on the conditions in section 1.
3. Guards move into a committed `pnpm-workspace.yaml`: pnpm 11 reads only auth/registry from `.npmrc` and reads env
   only as `pnpm_config_*` [S P16], so **today's `.npmrc` and Paseo `NPM_CONFIG_*` no longer guard pnpm**. A CI guard
   script asserts the effective values.
4. CI gap: **`pnpm audit signatures`** (checks registry signatures against the *lockfile* integrity, since pnpm 11.1.0)
   [S P10, P17] **plus** `npm audit signatures` run over a hoisted copy of the same `pnpm-lock.yaml`, to keep the
   provenance-attestation check that pnpm lacks. Pass means equal counts against the npm baseline.
5. Store: `~/.local/share/pnpm/store` (pnpm's Linux default) on the `/dev/sdd` ext4 root, which also holds
   `~/.paseo-trial/worktrees` [M], mode 700. Concurrent installs are supported [S P5]. **Never edit `node_modules`**:
   its files are hard links shared by every worktree.
6. Codex seats share the store **only through escalated (unsandboxed) installs**. The store never becomes a Codex
   writable root. Fallback: a per-worktree store.
7. `@yaarian/shared: "*"` must become `"workspace:*"`. Under pnpm, `"*"` is not linked by default (it would be
   resolved from the registry, a dependency-confusion path) [S P14]. `@yaarian/shared` is unclaimed on npm [M: 404].

## 1. Layout: isolated vs hoisted

Facts. pnpm's isolated linker symlinks each dependency from a virtual store in `node_modules/.pnpm`. The hoisted linker
builds "a flat `node_modules` without symlinks" [S P2]. Both import files from the store, hard-linking them on ext4
[S P5, P12]. Expo: "Starting with SDK 54, Expo supports isolated dependencies" [S E1]. Autolinking "resolves the
dependencies of your app and any dependency or peer dependency recursively" [S E3]. Transitive React Native modules
are autolinked from SDK 54 [S E4]. This matters because 15 of our Gradle library modules (`expo-constants`,
`expo-dev-launcher`, ...) are transitive [native-build.md]. Metro needs no manual `watchFolders` with
`expo/metro-config` [S E1], and from SDK 56 "projects that symlink to dependencies outside of the project root will now
resolve correctly" [S E5]. Gradle: Expo templates resolve `react-native` with Node instead of hard-coded paths: "All
Expo SDK modules and templates have these dynamic references and work with monorepos" [S E1]. jest-expo 58 already
exempts `.pnpm` in `transformIgnorePatterns` (`'/node_modules/(?!(.pnpm|react-native|...'`) [S E6]. Against this:
`create-expo-app` still writes `nodeLinker: hoisted` for pnpm by default, while saying it can be deleted on SDK 54+
[S E2]. The monorepo guide says "If you encounter issues with isolated installations with pnpm, switch to the hoisted
installation strategy" [S E1].

**Recommendation: isolated.** Expo supports it for SDK 58. It is pnpm's default. It also blocks phantom dependencies,
which matters here because `packages/shared` is an interface lock. Known risks to test in Step 2:
- TypeScript picks up every `@types/*` in parent `node_modules/@types`. npm hoists `@types/node`, `@types/pg` and the
  rest to the root, so each workspace sees them all. With isolated, each workspace sees only its own [A]. If
  `typecheck` fails for that reason, declare the already-locked version in that workspace (same name@version, so the
  version diff stays identical) and update DEPENDENCIES.md. Do not use hoist patterns.
- Undeclared runtime imports (phantom deps) fail at test time. Fix them the same way.

**Switch to `nodeLinker: hoisted`** (one line in `pnpm-workspace.yaml`, nothing else changes) if any of these fails
because of the layout and the fix would need a config or code change beyond declaring locked packages: Android
`assembleDebug`, the Metro export, the jest-expo smoke test, or `test:e2e`. Record the failing log in the PR. Hoisted
loses only the strictness: same store, same hard links, about the same saving.

Workspaces: `pnpm-workspace.yaml` `packages: [packages/*, services/*, apps/*]`. Drop `workspaces` from `package.json`
(pnpm does not read it). Scripts: `npm run build -w @yaarian/shared` becomes `pnpm --filter @yaarian/shared run build`,
and `npm run X --workspaces --if-present` becomes `pnpm -r --if-present run X` (topological order; root excluded, as
with npm) [A]. `npx expo ...` becomes `pnpm exec expo ...` from `apps/mobile`.

## 2. Guardrails and the pnpm version

**Version.** 14 days before 2026-12-19 is 2026-12-05. Registry `time` [S P20, M]:

| candidate | published | age | verdict |
|---|---|---|---|
| 11.29.0 | 2026-11-22 13:58Z | 27 d | **chosen**. Pure JS (`bin/pnpm.mjs`), no lifecycle scripts, Node >= 22.13, signed and SLSA provenance |
| 11.29.1 | 2026-12-10 | 9 d | too young (notes list no security fix) |
| 12.27.0 | 2026-12-04 13:22Z | 15 d | old enough but rejected: see below |
| 12.28.0 | 2026-12-07 | 12 d | too young |

Why not 12.27.0: (1) the 12.x npm package runs `preinstall`/`postinstall: node install.js` and pulls 16 optional
`@pnpm/exe.*` native binaries [M `npm view`]. That conflicts with our no-install-scripts rule, and corepack 0.36 may not
run it at all [A]. (2) 12.28.0 fixed RUSTSEC-2026-0650, "a stack overflow ... that crafted JSON, such as a malicious
registry response, could trigger", so 12.27.0 is exposed [S P19]. (3) The 11 line is still maintained (11.29.1 on
12-10). Move to 12.x later as an ordinary reviewed bump.
Pin: `"packageManager": "pnpm@11.29.0+sha512.d913f9b37cd5fe6780052e809774edabb7bdcf69a6e6d9b8fd3b38bc052fa8a7d891b6c201a38fb504a07ffce2e5e8c262ef54fb8f57db62f22d353a30bc8a96"`.
That is the hex form of the registry integrity `sha512-2RP5s3zV...MLyKlg==` [M]. Corepack's hash format is [A].
Also add `"devEngines": {"packageManager": {"name": "pnpm", "version": "11.29.0", "onFail": "error"}}`, so npm
refuses `install`/`ci`/`run` here [S N4; refusal [A], tested in section 7].

**Proposed `projects/yaarian/pnpm-workspace.yaml`** (guards; the CI guard script checks every key):
```yaml
packages: [packages/*, services/*, apps/*]
nodeLinker: isolated            # fallback: hoisted (section 1)
saveExact: true
minimumReleaseAge: 20160        # 14 days, in minutes
minimumReleaseAgeStrict: true   # fail instead of falling back to a younger version
ignoreScripts: true             # parity with npm ignore-scripts=true
strictDepBuilds: true           # unreviewed build scripts fail the install
allowBuilds: {esbuild: false, '@parcel/watcher': false, fsevents: false}   # reviewed: never run
blockExoticSubdeps: true        # no git/tarball sources below direct deps
ignoreCompatibilityDb: true     # no silent packageExtensions: keeps the resolved set identical to npm's
verifyStoreIntegrity: true
verifyDepsBeforeRun: error      # `pnpm run` must never start a hidden install
pmOnFail: error                 # default `download` would fetch another pnpm by itself
```
Sources: [S P3, P4, P6, P7, P8]. `minimumReleaseAgeStrict` "is non-strict for backward compatibility" [S P3], so it is
set explicitly. `ignoreCompatibilityDb`: "patches are applied from Yarn's `@yarnpkg/extensions` package, plus pnpm's
own curated entries" [S P6]. That would add dependencies npm never had. `trustPolicy: no-downgrade` [S P3] is optional:
try it in Step 2. If it flags locked packages, do not add exclusions. List them for the human instead (open question 4).

**Install scripts.** The lockfile has 3 packages with `hasInstallScript` [M]. None needs it here:
- `esbuild` 0.28.2: its postinstall only checks the platform binary. `@esbuild/linux-x64` comes in through
  `optionalDependencies`.
- `@parcel/watcher` 2.6.0: its script is a source-build fallback. The prebuilt `@parcel/watcher-linux-x64-glibc` is an
  optional dependency.
- `fsevents` 2.3.3: macOS only, skipped on Linux.

`@livekit/rtc-node` ships prebuilt `@livekit/rtc-ffi-bindings-*` with no script [M]. Today's npm installs already run
with `ignore-scripts`, so nothing changes. **No `allowBuilds: true` entry is requested** (`false` entries record a
review; they approve nothing).

**Mapping of today's guards** (pnpm settings live in `pnpm-workspace.yaml` unless stated):

| today | pnpm 11 equivalent |
|---|---|
| `.npmrc` `ignore-scripts=true` | `ignoreScripts: true` + `strictDepBuilds: true` + `allowBuilds` with only `false` entries |
| `.npmrc` `save-exact=true` | `saveExact: true` |
| `.npmrc` `min-release-age=14` (days) | `minimumReleaseAge: 20160` (minutes) + `minimumReleaseAgeStrict: true` |
| `.npmrc` (file) | keep, with `registry=https://registry.npmjs.org/` added. It still guards the npm commands that remain (`npm view`, the npm signature step). pnpm reads only registry/auth from it [S P1] |
| env `NPM_CONFIG_IGNORE_SCRIPTS=true` | no effect on pnpm 11 (env prefix is `pnpm_config_*`) [S P16]. Keep it for npm. The committed yaml plus the CI guard replace it |
| env `NPM_CONFIG_SAVE_EXACT=true` | as above; `saveExact` |
| env `NPM_CONFIG_MIN_RELEASE_AGE=14` | as above; `minimumReleaseAge: 20160` |
| env `UV_NO_BUILD=1` | unchanged |
| deny `Bash(npm config set*)` | add `Bash(pnpm config set*)`, `Bash(pnpm config delete*)` |
| deny `*IGNORE_SCRIPTS=false*`, `*ignore_scripts=false*` | add `Bash(*pnpm_config_*)`, `Bash(*PNPM_CONFIG_*)` (agents never set pnpm env) |
| deny fragments for `pnpm` (`git+`, `://`, `github`, `.tgz`, `--registry`, `--global`, ` -g`, `--min-release-age`, ...) | keep; add `--config.`, `--minimum-release-age`, `--dangerously-allow-all-builds`, `--allow-build`, `--trust-lockfile`, `--store-dir`, `--node-linker`, `--shamefully-hoist`, `--package-import-method`, `--no-verify-store-integrity`, `gh:`, `jsr:`, `runtime:`, `link:`, `file:` |
| ask `pnpm add:*`, `pnpm install:*` | **remove from ask** (they become the autonomous tools, as `npm install`/`npm ci` are today) |
| ask `npm rebuild:*` | keep; add ask `pnpm rebuild`, `pnpm approve-builds`, `pnpm dlx`, `pnpx`, `pnx`, `pnpm patch`, `pnpm patch-commit`, `pnpm import`, `pnpm store prune` (deletes shared data), `pnpm self-update`, `pnpm setup`, `pnpm env`, `pnpm runtime`, `pnpm link`, `corepack` |
| `npm install`/`npm ci` (autonomous today) | **deny** `npm install`, `npm i `, `npm ci`, `npm add`, `npm update`, `npm dedupe`, `npm uninstall` (they would recreate `package-lock.json` and an unshared tree) |
| new | deny `Edit`/`Write` on `**/node_modules/**` and `~/.local/share/pnpm/**` (hard-link hazard, section 4) |

Registry only: the guard script also requires every `pnpm-lock.yaml` `resolution` to be `{integrity: ...}` only (no
`tarball:`, `git`, `directory`), no `registries`/`namedRegistries`, no `.pnpmfile.*`, no `patchedDependencies`, and
`pnpm config get registry` equal to `https://registry.npmjs.org/`.

## 3. CI gap: replacing `npm audit signatures`

What npm checks today: it loads the *installed* tree (`arb.loadActual()`). For each registry node it verifies the
registry's ECDSA signature over `${name}@${version}:${integrity}` and the provenance attestations [S N1-N3]. The integrity
comes from the registry manifest (`pacote.manifest`), not from our lockfile [S N2].

**Step A (native, required):** `pnpm audit signatures` after `pnpm install --frozen-lockfile`. It "Verifies the ECDSA
registry signatures of installed registry packages against the public keys each registry publishes at
`/-/npm/v1/keys`", and "Signatures are verified against the package integrity recorded in the lockfile". It exits 1 on
any invalid signature [S P10, P17]. That is a stronger tie than npm's (lockfile to signature). Limit: no attestation
check [S: not on P10].

**Step B (attestation parity, required):** `scripts/npm-signature-parity.sh`, about 25 lines:
copy `projects/yaarian` without `node_modules` to `$RUNNER_TEMP/sigtree`, append `nodeLinker: hoisted` to the copy's
`pnpm-workspace.yaml`, run `pnpm install --frozen-lockfile --offline` there (warm store, scripts still off), then run
`npm audit signatures` in it. The hoisted tree is a plain npm-shaped directory tree that `loadActual` can read [A].
Limits: npm verifies the registry's integrity, not ours (Step A covers that); nodes npm cannot read would be skipped
silently [A]. So the pass rule is numeric:
**"audited N packages", "N ... verified registry signatures" and "M ... verified attestations" must equal the npm
baseline** taken on `main` before the switch (`npm ci --ignore-scripts && npm audit signatures`). Same resolved set,
same N and M. Any difference blocks the PR. If Step B cannot be made to work, the fallback is not a custom crypto
script (verifying attestations needs the `sigstore` package, a new dependency). Instead, ask the human to accept
"Step A + `trustPolicy: no-downgrade`" as the provenance control (open question 3).

**Negative test:** in a scratch copy, swap one `integrity` in `pnpm-lock.yaml` for another package's. `pnpm audit
signatures` must exit 1.

## 4. Store

- **Location:** `/home/fraz79/.local/share/pnpm/store` (pnpm's Linux default; pnpm adds a `v11` subdirectory [A])
  [S P5]. It is on `/dev/sdd` ext4 `/`, the same filesystem as `~/.paseo-trial/worktrees` [M `df`, `stat -f`]. Hard
  links work "only ... on the same filesystem"; otherwise pnpm copies [S P5, P13]. Never `/tmp` (11 GB tmpfs), never
  `/mnt/*`. The repo sets no `storeDir`: a home path would break CI. The human creates it once with
  `install -d -m 700 ~/.local/share/pnpm` (owner fraz79; every agent runs as uid 1000). Agents and CI assert
  `pnpm store path` (section 7). `PNPM_HOME`/`XDG_DATA_HOME` would move it [S P5], so they must stay unset or point at
  the same place.
- **Concurrency:** "Ordinary installs can run in parallel and populate the same store on a local filesystem on the same
  machine". "pnpm keeps the locks that coordinate processes sharing a store outside the store, in a per-user
  directory". The SQLite index's "locking only works between processes on one machine" [S P5]. All our worktrees are on
  one WSL machine. Do not enable `frozenStore`. Step 2 runs 3 installs at once (section 7).
- **Hard-link hazard (new risk, TB7):** "Every file of every package inside `node_modules` is a hard link to the
  content-addressable store" [S P12]. So writing into a file under any `node_modules` changes it for every worktree
  (inference from hard-link semantics). Today each worktree is isolated. Mitigations: the PROJECT.md rule "never modify
  `node_modules`"; the Edit/Write deny above; `verifyStoreIntegrity: true` (default; modified files are re-checked
  before linking) [S P5]; and `pnpm store status` ("Checks the packages listed in the current project's lockfile for
  modifications", fails `ERR_PNPM_MODIFIED_DEPENDENCY`) [S P11] in reviewer acceptance. CI always installs on a clean
  runner, so it is unaffected. Add one line to `docs/threat-model.md` TB7.
- **Codex seats:** the sandbox is `workspace-write`, writable roots = worktree + `ship/reports`, `network_access: false`
  [M paseo_policy.py]. A sandboxed install cannot reach the registry, so Codex installs already go through an
  approval escalation that runs unsandboxed [A: confirm with the operator]. An escalated `pnpm install
  --frozen-lockfile` can therefore write the shared store. Sandboxed test runs only read `node_modules`: the hard links
  and the `.pnpm` symlink targets are inside the worktree, so they need no store access. **Do not add the store to
  `writable_roots`**, which would let any sandboxed Codex command change shared files. This needs a standing approval
  that names exactly that command and the store path (PROJECT.md "Approvals" currently forbids escalations that write
  outside the worktree). **Fallback** if the human declines: Codex seats use a per-worktree store
  `<worktree>/projects/yaarian/node_modules/.pnpm-store`, set by the Codex provider env (`pnpm_config_store_dir` [A]).
  Those seats get no saving, but there is no cross-worktree risk. pnpm 12 does this automatically in sandboxes [S P18].
- **WSL note [A, not verified]:** deleting files inside WSL does not shrink the ext4 VHDX on C: by itself. The C:
  saving needs `wsl --shutdown` and a compaction or sparse mode (Microsoft "WSL disk space" docs, not fetched). This is
  a human step.

## 5. Conversion and the version-diff check

`pnpm import` reads `package-lock.json`, but "The import is not a one-to-one conversion. The versions in the source
lockfile are preferred during a fresh resolution" [S P9]. Our manifests pin exactly, so identical output is expected
but **must be proven**. `scripts/lockfile-diff.mjs` (Node 24, no dependencies, about 80 lines) takes
`--npm <package-lock.json>` (in the PR: `git show origin/main:projects/yaarian/package-lock.json`) and
`--pnpm pnpm-lock.yaml`:
1. npm side: for each `packages` key `k` other than `""` with no `link`: `name = entry.name ?? k after the last
   "node_modules/"` (`entry.name` handles the 5 `npm:` aliases, e.g. `@jest/react-is-18 -> react-is@18.3.1` [M]). Emit
   `name@version`, `integrity` and the `optional`/`dev` flags. Expect **1,137 unique name@version** [M], including 105
   os/cpu-specific optional packages [M].
2. pnpm side: in the top-level `packages:` section, each two-space-indented key `'<name>@<version>':` (v9 lockfiles
   carry peer suffixes only in `snapshots:`), with its `resolution.integrity`. pnpm lists optional packages for every
   platform [A]; a missing one is a diff, not an excuse.
3. Workspace links: npm `link: true` entries (`@yaarian/{backend,mobile,shared}` [M]) against pnpm importer entries
   whose `version` starts with `link:`.
4. Direct deps per importer (`.`, `apps/mobile`, `packages/shared`, `services/backend`): npm resolution (`<ws>/node_modules/<n>`,
   else `node_modules/<n>`) against pnpm `importers[ws].*[n].version` with any `(peer)` suffix removed.
5. Print `only-in-npm`, `only-in-pnpm`, `integrity-mismatch`, `direct-mismatch` and `link-mismatch`; **exit 1 if any
   is non-empty**.
6. Cross-check: every name@version in `pnpm list -r --depth Infinity --json --lockfile-only` must be in set 2 (this
   catches parser misses).

A non-empty diff stops Step 2. The worker reports it. No `overrides` or pins may be added to force equality.

## 6. What changes

- **CI (`.github/workflows/yaarian.yml`):** add, before setup-node,
  `pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1` (2026-11-03) with
  `package_json_file: projects/yaarian/package.json`; it reads `packageManager` [S P21]. Keep `actions/setup-node`
  (same SHA, `.nvmrc`) with `cache: pnpm`, `cache-dependency-path: projects/yaarian/pnpm-lock.yaml`. Steps:
  `node scripts/check-pnpm-guards.mjs` -> `pnpm install --frozen-lockfile` -> `pnpm audit signatures` ->
  `bash scripts/npm-signature-parity.sh` -> compose -> `pnpm run typecheck|lint|test:m1|test:e2e`. No corepack in CI
  ("Do not use Corepack" [S P15]). `pnpm/setup` (what pnpm's docs use) would also replace setup-node and the Node
  source: a bigger change for no gain here.
- **`scripts/check-pnpm-guards.mjs` (new, about 60 lines):** asserts with `pnpm config get <key>` the values in section 2
  (`minimumReleaseAge >= 20160`, no `allowBuilds` value `true`, `dangerouslyAllowAllBuilds` false, and so on), the
  `packageManager`/`devEngines` pin, the registry-only lockfile, `@yaarian/*` deps as `workspace:`, and no
  `package-lock.json`. It also covers pnpm 11 silently ignoring a misspelled key (pnpm 12 rejects them [S P18]).
- **`.pre-commit-config.yaml`:** the secret and large-file excludes name `package-lock.json` (lines 21, 31). Switch them
  to `pnpm-lock.yaml`, or integrity hashes may trip detect-secrets [A].
- **PROJECT.md (human merges):** in "Dependencies", the tool becomes `pnpm add --save-exact <pkg>@<exact>` (with
  `--filter <ws>`), the lockfile becomes `pnpm-lock.yaml`, the guards line cites `pnpm-workspace.yaml` instead of
  `NPM_CONFIG_*`, `npm audit --omit=dev` becomes `pnpm audit --prod` [A flag], and "still human-approved" adds
  `pnpm rebuild`/`approve-builds`, any `allowBuilds: true` entry, `pnpm store prune` and `corepack`. Reviewers run
  `pnpm install --frozen-lockfile`. **The standing "orchestrator may approve `npm ci`" rule** is replaced by
  `pnpm install --frozen-lockfile` from the committed `pnpm-lock.yaml`, which writes only the worktree's
  `node_modules` and the shared store, never with a changed lockfile. Add the rule "never modify `node_modules`". In
  the yaarian "Checks" line, `npm ci`/`npm run` become `pnpm install --frozen-lockfile`/`pnpm run`.
- **DEPENDENCIES.md:** runtime line "npm 11" becomes pnpm 11.29.0 (pinned via `packageManager`); `@yaarian/shared`
  becomes `workspace:*`; the Install section becomes `pnpm install --frozen-lockfile`; the "root, hoisted" wording
  changes (root devDeps are visible to the root ESLint config only); add the guard summary.
- **Paseo policy (`~/projects/paseo-ml-ship/ops/paseo_policy.py`, outside this repo; agents cannot edit it):** the
  table in section 2. Step 2 delivers it as `ship/reports/review-artifacts/T-022/paseo_policy.patch` plus a test log
  from a throwaway config, like the 2026-12-18 live test.
- **Human approvals needed:** (1) `corepack enable pnpm` with Node 24.21 (tool install: shims in the fnm Node bin dir;
  downloads 11.29.0); (2) the paseo_policy change; (3) creating `~/.local/share/pnpm` with mode 700; (4) the
  PROJECT.md text, including the Codex escalation rule; (5) deleting the old npm `node_modules` in existing worktrees.
  **The disk saving only appears after that deletion.** (6) No `allowBuilds: true` entries are requested. The
  `package-lock.json` deletion is already approved by D-026.

## 7. Step 2 PR plan

**Start when:** the current M1 review round has merged (D-026), approvals 1-3 are done, and no open PR changes
`package-lock.json` (in-flight dependency PRs must land first or be regenerated afterwards).
**Files:** `projects/yaarian/{package.json, pnpm-workspace.yaml (new), pnpm-lock.yaml (new, generated),
package-lock.json (deleted), .npmrc, apps/mobile/package.json, services/backend/package.json, DEPENDENCIES.md,
scripts/check-pnpm-guards.mjs, scripts/lockfile-diff.mjs, scripts/npm-signature-parity.sh,
apps/mobile/__tests__/layout-smoke.test.tsx (about 10 lines: renders a `react-native` View and imports `expo`),
apps/mobile/docs/native-build.md (if merged by then)}`, `.github/workflows/yaarian.yml`, `.pre-commit-config.yaml`,
`PROJECT.md`, `docs/threat-model.md` (one line). Expected size: **about 300-380 changed lines** excluding lockfiles,
which is within the 400-line limit. No critical path is touched (`packages/shared/**` unchanged), but D-026 still
calls for an Astra supply-chain review and an Opus second review.

**Order:**
1. On `main`, record baselines: `npm audit signatures` N/M; `du -sk -c` over the `node_modules` of 3 named worktrees
   in **one** `du` call, plus `df -k /`; Metro export size and module count; the Gradle module list.
2. Edit the manifests and `pnpm-workspace.yaml`. Run `pnpm import` with `package-lock.json` present.
   `lockfile-diff.mjs` must exit 0.
3. Delete `package-lock.json` (D-026). In a fresh worktree (no npm `node_modules`), `pnpm install --frozen-lockfile`
   must leave `pnpm-lock.yaml` unchanged (`git diff --exit-code`).
4. Guard script, `pnpm audit signatures`, then the parity script (N/M equal to the baseline).
5. Functional checks, then CI, the policy patch and docs.

**Acceptance tests** (all from `projects/yaarian/`; logs go to `ship/reports/review-artifacts/T-022/`):
1. `pnpm run typecheck`, `pnpm run lint`, `pnpm run test:m1`, `pnpm run test:e2e` exit 0, with
   `docker compose -f infra/docker-compose.yml up -d --wait` healthy.
2. The jest-expo smoke test passes inside `test:m1`.
3. Metro: `pnpm --filter @yaarian/mobile exec expo export --platform android --output-dir <worktree>/.scratch/bundle`
   [A command] exits 0. Bundle size within 1% of the npm baseline and the same module count.
4. Android: `pnpm exec expo prebuild --platform android --no-install` then
   `./gradlew assembleDebug -Pandroid.builder.sdkDownload=false` gives BUILD SUCCESSFUL. The library modules equal
   the list in native-build.md, and `liblkjingle_peerconnection_so.so` is present in all 4 ABIs. No SDK install lines.
5. `lockfile-diff.mjs` exits 0; the guard script exits 0; `pnpm audit signatures` exits 0; parity N/M equal the baseline.
6. Negative tests: the tampered-integrity audit exits 1. `npm ci` in a scratch copy fails (devEngines). In a scratch
   copy, `pnpm add -D pnpm@12.30.1` (published 2026-12-17) fails on the age floor. Removing an `allowBuilds` entry in a
   scratch copy fails the install (`strictDepBuilds`). The guard script fails when `minimumReleaseAge: 1440`.
7. Store: `pnpm store path` is under `/home/fraz79/.local/share/pnpm/store`. Three worktrees run `pnpm install
   --frozen-lockfile` at the same time and all exit 0. `pnpm store status` is clean in each. A sample file under
   `node_modules/.pnpm` has a link count >= 4 (`stat -c %h`).
8. Disk: the same 3 worktrees before and after, in one `du -sk -c` call that includes the store, plus the `df -k /`
   delta. Estimate only [A]: today about 840 MB x 29 worktrees with Yaarian `node_modules` ~= 24 GB [M: 864/833/834 MB
   samples, 29 trees], plus a 3.0 GB `~/.npm` cache [M]. After: store ~1 GB plus about 50-100 MB of directories per
   worktree (the npm tree has 12,815 dirs and 74,496 files [M]), so ~3-4 GB in all.
9. `bash scripts/check.sh` passes; the required checks `check (3.11)`, `check (3.12)` and `yaarian` are green.

**Rollback:** if a layout problem appears after merge, switch to hoisted first (one line). Full rollback: a revert PR
of the single merge commit restores `package-lock.json`, the npm CI and the docs. The human restores the previous
`paseo_policy.py` (git in paseo-ml-ship), runs `corepack disable pnpm` if wanted, and deletes the pnpm
`node_modules` (a deletion) before `npm ci`. The store is harmless if left; removing it is a human deletion.

## Open questions for the human (numbered, each standalone)

1. Codex seats and the shared pnpm store: (a, recommended) allow the orchestrator to approve a Codex escalation of
   exactly `pnpm install --frozen-lockfile`, which writes the worktree and `~/.local/share/pnpm/store`; or (b) Codex
   seats keep a per-worktree store (no disk saving for those seats).
2. Old npm `node_modules` in existing worktrees (about 24 GB): (a, recommended) after merge, you delete them in one
   batch from a list the orchestrator prepares; or (b) delete each one when its worktree is next used.
3. Only if the npm attestation-parity step cannot work: (a) accept `pnpm audit signatures` plus
   `trustPolicy: no-downgrade` as the provenance control; or (b, recommended in that case) keep the migration blocked
   until parity works.
4. If `trustPolicy: no-downgrade` flags locked packages: (a, recommended) leave `trustPolicy` off and record the list;
   or (b) enable it with per-package exclusions.
5. WSL disk: do you want a compaction or sparse-mode step on the C: VHDX after the deletion? The saving does not reach
   C: without it [A].

## Step 2 implementation decisions (deviations from the design above; orchestrator-accepted 2026-12-19)

1. **No `devEngines`.** Measured with pnpm 11.29.0: when `devEngines.packageManager` and `packageManager` are both
   present, pnpm prints `Cannot use both "packageManager" and "devEngines.packageManager" ... "packageManager" will be
   ignored` on every call, so the sha512 pin would not be enforced by pnpm. `devEngines` is dropped. npm is refused
   instead by `"engines": {"npm": "please-use-pnpm"}` plus `engine-strict=true` in `.npmrc`. Tested: in a minimal
   project with the same two settings `npm install` exits 1 with `EBADENGINE`; in the real tree `npm ci` exits 1 for
   lack of a `package-lock.json` (`EUSAGE`) and `npm install` exits 1 on the `workspace:` protocol
   (`EUNSUPPORTEDPROTOCOL`), before the engines check is reached (F-T-022-307). `scripts/check-pnpm-guards.mjs`
   asserts both settings.
2. **`packageManagerDependencies` in `pnpm-lock.yaml`.** pnpm records `pnpm` and `@pnpm/exe` (with its platform
   binaries) under the root importer. They are pnpm itself, not project dependencies, and are not installed
   (`pmOnFail: error`). `lockfile-diff.mjs` lists them separately and does not compare them.
3. **Age floor and the committed lockfile: see D-045** (the npm lockfile on main pins 101 versions that are younger
   than 14 days today).

## Fix pass 1 decisions (PR #58 round 1; findings F-T-022-401..409, 301..311)

4. **Guards read what pnpm resolves, and the raw files first** (401, 402): scoped registries, `registries`,
   `pnpmfile`, `globalPnpmfile` and `configDependencies` are rejected from the raw files, and the guard exits there BEFORE any pnpm call (fix pass 2, 402), then
   again as resolved for hooks set outside the repository.
5. **Age exceptions are an approved set, not lockfile membership** (403): `scripts/approved-release-age-exclude.txt`
   (sorted, 169 = D-045's 101 plus D-048's 68), digest pinned in `scripts/pnpm-guard-exclude.mjs`.
6. **CI runs the pnpm archive whose sha512 is committed** (404): `scripts/install-pinned-pnpm.mjs` replaces
   `pnpm/action-setup`, which strips the digest. Corepack was the alternative; it checks the sha512 only on first
   download, so the installer (download, compare, `npm install` of that exact file) is the stronger path.
7. **Signature coverage** (407, 310): `pnpm audit signatures` verifies 951 of the 1039 installed name@version, and npm's
   own audit takes the integrity from the registry manifest (N2), not from our lockfile. So
   `scripts/verify-lock-signatures.mjs` verifies every lockfile entry against the LOCKFILE integrity before install
   (it also fails a locked script-declaring package without a denied-build decision, 405), and the npm parity step
   audits every installed copy and the attestations after install.
8. **Build decisions** (405, 306, D-072): the replacement for acceptance 6's "removing an allowed build fails the
   install" is `scripts/check-installed-builds.mjs` (no installed script-declaring package lacks a `false` decision or
   has run) in CI on every install, plus the pre-install check above and the guard's fixed list of denied builds.
9. **Parity counts** (406, closed by D-081, the version-level check approved): the baseline counts are copies in npm's layout (1349 copies,
   64 versions with several copies); pnpm's hoisted layout of the same 1039 name@version is 1120 copies (39 versions
   with several copies). The parity script keeps the attested-set comparison and pins the pnpm-layout counts as a
   regression guard; it does not claim the npm counts. How to update the recorded numbers after a dependency change
   is in DEPENDENCIES.md (502).
10. **Section 5 step 6 cross-check not implemented** (309): `pnpm list -r --depth Infinity --json --lockfile-only`
    against the parsed set is dropped. Three independent parsers now agree on the 1136 project entries: `lockfile-diff.mjs`,
    `verify-lock-signatures.mjs` (1154 including pnpm's own closure) and the reviewers' YAML-based verification
    (`astra-sc-verify.py`, `r1c`), and the installed tree (1039) is a subset of that set (`astra-sc-coverage.py`).

## Fix pass 2 decisions (PR #58 round 2, D-084; findings F-T-022-402 residual, 501, 502)

11. **The guard stops after its file checks when they found a problem** (402): a configured hook runs on the first pnpm
    call, so `check-pnpm-guards.mjs` exits there; it never loads a hook it rejects (the reviewer's test
    `scripts/r2-opus-402-hook-not-loaded.test.mjs`, 3 of 3 failing at 83d2bc0). The static key check now also matches
    quoted, indented and flow-mapping spellings. The pnpmfile message no longer prints a path.
12. **No pnpm call before the guard in CI** (501): `setup-node`'s `cache: pnpm` ran `pnpm store path` in the project
    before the guard, so it is removed (no new action; the cost is a cold pnpm store in CI). A static test keeps it out.
13. **Parity expectations are documented and set-checked** (502): DEPENDENCIES.md has the update procedure, and the
    parity step also fails if an installed name@version is not a project entry of the lockfile.

## Fix pass 3 decisions (PR #58 fix-pass-2 check, D-089; findings F-T-022-402 residual, 601, 602, 603, 605)

14. **A plain-key allow rule instead of a list of spellings** (402, 601): pnpm reads `pnpm-workspace.yaml` as real YAML,
    so `"pnpm\x66ile"`, `"pnpmfil\u0065"` and an alias used as a key all set the hook. Listing spellings cannot be complete,
    so `scripts/pnpm-guard-static.mjs` refuses the YAML features that can change what a key says (any backslash, aliases,
    anchors, tags, `?` complex keys, directives and document markers; comments are dropped first) and keeps the earlier
    plain, quoted, indented and flow key matches. No new dependency. Environment variables `pnpm_config_pnpmfile`,
    `pnpm_config_global_pnpmfile` and `*config_dependencies` (any case, `-` or `_`) are refused too. All of it runs before
    the first pnpm call, so nothing rejected earlier can pass now.
15. **CI order and messages** (602, 603, 605): the guard step runs before the script tests (some tests run pnpm in a tree
    copy); the workflow test also catches a quoted `cache: 'pnpm'` and any pnpm command before the guard, without a
    `pnpm store path` exception; a pnpm call that fails inside the guard prints one fixed line, no path or stack trace.

## Fix pass 4 decisions (PR #58 round-2 Astra delta T-022.6, D-096; findings F-T-022-402 residual, 801..805)

16. **Pin the bytes instead of chasing spellings** (402, D-096): a third reviewer found two more ways to make pnpm load a
    hook through `pnpm-workspace.yaml` (`lockfileDir: sub`, which loads `sub/.pnpmfile.*`, and an environment-fallback
    key `${X:-pnpmfile}`), so the spelling-by-spelling approach of fix passes 2 and 3 cannot be finished. The guard now
    pins the sha256 of `pnpm-workspace.yaml` and `.npmrc` (any change fails until a reviewed digest update), forbids
    `lockfileDir`, `pnpmfile`, `globalPnpmfile`, `configDependencies` and `${...}` outright, reads the user and global
    pnpm config as TEXT, and refuses hook-related environment variables, all before the first pnpm call. The earlier YAML
    allow rule stays as a second layer. The probes re-pin a scratch copy (a simulated reviewed update) so the deeper
    checks keep being tested. Consequence: a legitimate edit of either file needs a digest update in the same PR.
17. **Parity step** (801, 802): the D-072 installed-build check also runs on the hoisted tree it installs (`declaredBuilds`
    walks both layouts), and both `npm audit signatures` calls must exit 0 before their output is read.
18. **Strict lockfile parsing** (804): see DEPENDENCIES.md; 1154 of 1154.
19. **Output** (803, 805): the guard, the lock verifier and the parity script print setting names, scope names and fixed
    text only. The installer's `pnpm --version` runs outside the project because pnpm loads a configured pnpmfile even
    for `--version` inside a project (tested).
20. **Not taken from the fix-pass-3 check** (F-T-022-701, 702): the pin makes both moot (an edited workspace file never
    reaches pnpm, so there is no pnpm reason to keep, and a trailing-comment edit needs a digest update anyway). The
    comment-prose false positives (701) fail closed; backlog.

## Sources

- P1 https://pnpm.io/settings: "Only auth, registry, TLS, proxy, and `local-address` settings are read from `.npmrc` files."
- P2 https://pnpm.io/settings/node-modules#nodelinker: isolated: "dependencies are symlinked from a virtual store at `node_modules/.pnpm`"; hoisted: "a flat `node_modules` without symlinks is created."
- P3 https://pnpm.io/settings/dependency-resolution: "`minimumReleaseAge` defines the minimum number of minutes that must pass after a version is published"; minimumReleaseAgeStrict "is non-strict for backward compatibility."; blockExoticSubdeps: "only direct dependencies ... may use exotic sources"; trustPolicy: "When set to `no-downgrade`, pnpm will fail if a package's trust level has decreased".
- P4 https://pnpm.io/settings/build: "Packages not listed in `allowBuilds` are disallowed by default and are treated as unreviewed."; strictDepBuilds: "the installation will exit with a non-zero exit code if any dependencies have unreviewed build scripts"; ignoreScripts: "Do not execute any scripts defined in the project `package.json` and its dependencies."
- P5 https://pnpm.io/settings/store: storeDir "On Linux: ~/.local/share/pnpm/store"; "as hard links are only possible on the same filesystem"; "Ordinary installs can run in parallel and populate the same store on a local filesystem on the same machine."; "pnpm keeps the locks that coordinate processes sharing a store outside the store, in a per-user directory."; "SQLite's locking only works between processes on one machine"; verifyStoreIntegrity: "if a file in the store has been modified, the content of this file is checked before linking it".
- P6 https://pnpm.io/settings/other: saveExact: "`pnpm add` saves the resolved version without a range operator"; ignoreCompatibilityDb: "The patches are applied from Yarn's `@yarnpkg/extensions` package, plus pnpm's own curated entries."
- P7 https://pnpm.io/settings/cli: pmOnFail (default `download`) "Overrides the `onFail` behavior of both the `packageManager` field and `devEngines.packageManager`".
- P8 https://pnpm.io/settings/build: verifyDepsBeforeRun (default `install`): "Automatically runs install if `node_modules` is not up to date."
- P9 https://pnpm.io/cli/import: "The import is not a one-to-one conversion."; "The versions in the source lockfile are preferred during a fresh resolution, so the result can differ where the source lockfile does not satisfy the manifests."
- P10 https://pnpm.io/cli/audit: "Verifies the ECDSA registry signatures of installed registry packages against the public keys each registry publishes at `/-/npm/v1/keys`."; "Signatures are verified against the package integrity recorded in the lockfile."; "The command exits with code `1` if any package has an invalid signature".
- P11 https://pnpm.io/cli/store: status "Checks the packages listed in the current project's lockfile for modifications in the project or global virtual store."
- P12 https://pnpm.io/symlinked-node-modules-structure: "Every file of every package inside `node_modules` is a hard link to the content-addressable store."
- P13 https://pnpm.io/faq: "the package store should be on the same drive and filesystem as installations, otherwise packages will be copied, not linked."
- P14 https://pnpm.io/workspaces: linkWorkspacePackages "Default: false"; `workspace:` "pnpm will refuse to resolve to anything other than a local workspace package."
- P15 https://pnpm.io/continuous-integration: "Do not use Corepack. It runs pnpm through a Node.js shim on every call."
- P16 https://github.com/pnpm/pnpm/releases/tag/v11.0.0: "`.npmrc` is auth/registry only — all other settings must live in `pnpm-workspace.yaml` or the new global `config.yaml`, and environment variables use the `pnpm_config_*` prefix"; "`strictDepBuilds` is `true` by default."; "`allowBuilds` replaces the old build-dependency settings".
- P17 https://github.com/pnpm/pnpm/releases/tag/v11.1.0 (2026-05-11): "Added `pnpm audit signatures` to verify ECDSA registry signatures for installed packages against keys from `/-/npm/v1/keys`".
- P18 https://github.com/pnpm/pnpm/releases/tag/v12.0.0: unknown workspace settings fail with `ERR_PNPM_UNRECOGNIZED_WORKSPACE_SETTINGS`; in an agent sandbox "the default store is now created at `<project>/node_modules/.pnpm-store`".
- P19 https://github.com/pnpm/pnpm/releases/tag/v12.28.0: "Fixed a stack overflow in pnpm and pnpr that crafted JSON, such as a malicious registry response, could trigger ... (RUSTSEC-2026-0650)".
- P20 `npm view pnpm time` / `npm view pnpm@11.29.0` / `npm view pnpm@12.27.0` (read 2026-12-19): dates and packaging as in section 2.
- P21 https://github.com/pnpm/action-setup (README): "You can continue using `pnpm/action-setup` with `actions/setup-node`, including for pnpm v11 and v12." Tag v6.1.1 -> commit 73e46992e05b19abd31f2f3c20e0e7370d762115 (`gh api`).
- E1 https://docs.expo.dev/guides/monorepos/: "Starting with SDK 54, Expo supports isolated dependencies."; "If you encounter issues with isolated installations with pnpm, switch to the hoisted installation strategy"; "You don't have to manually configure Metro when using monorepos if you use expo/metro-config."; "All Expo SDK modules and templates have these dynamic references and work with monorepos."
- E2 https://docs.expo.dev/more/create-expo/: "By default, a project created with create-expo-app and pnpm uses nodeLinker with its value set to hoisted"; "In SDK 54 and later, Expo supports isolated installations, and you can delete the nodeLinker setting".
- E3 https://docs.expo.dev/modules/autolinking/: "It resolves the dependencies of your app and any dependency or peer dependency recursively."
- E4 https://expo.dev/changelog/sdk-54: "React Native modules that are installed as transitive dependencies will now be autolinked."
- E5 https://docs.expo.dev/guides/customizing-metro/: "From SDK 56, Expo's file map supports on-demand filesystem access." ... "projects that symlink to dependencies outside of the project root will now resolve correctly."
- E6 https://github.com/expo/expo/blob/sdk-58/packages/jest-expo/jest-preset.js (L145-146): `'/node_modules/(?!(.pnpm|react-native|@react-native|...'`.
- N1 https://docs.npmjs.com/cli/v11/commands/npm-audit: "The `audit signatures` command will also verify the provenance attestations of downloaded packages."
- N2 https://github.com/npm/cli/blob/latest/lib/commands/audit.js (`auditSignatures`: `arb.loadActual()`) and lib/utils/verify-signatures.js (`_integrity: integrity` from `pacote.manifest(...)`).
- N3 https://docs.npmjs.com/about-registry-signatures: signed message `${package.name}@${package.version}:${package.dist.integrity}`.
- N4 https://docs.npmjs.com/cli/v11/configuring-npm/package-json#devengines: "will run before `install`, `ci`, and `run` commands"; "If you set `runtime.name` or `packageManager.name` to any other string, it will fail within the npm CLI."
- Not confirmed from docs (all marked [A]): React Native/Metro docs say nothing on pnpm; Metro's docs do not document symlink defaults.
