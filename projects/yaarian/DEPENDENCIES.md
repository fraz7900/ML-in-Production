# yaarian: dependency manifest (single source of truth)

Every `package.json` under `projects/yaarian/` must use exactly these versions, pinned exactly
(no `^`, `~`, ranges or tags). Adding, removing or bumping a package means editing this file in a
PR that the orchestrator reviews. Agents may run the install themselves under the guardrails in
PROJECT.md "Dependencies" and must report each change in the PR (`## Dependency report`).

Resolved on 2026-12-16 with read-only `npm view <pkg> version|peerDependencies|engines` and the
Expo SDK 58 `bundledNativeModules.json` (expo@58.1.4) plus the `expo-template-blank-typescript@sdk-58`
template. Nothing was installed.

Runtime: Node 24 LTS (`.nvmrc`; we have v24.21.0 locally), pnpm 11.29.0 (pinned with its sha512 in the root
`packageManager`; published 2026-11-22; T-022, D-026). Expo 58 requires Node
`^22.13 || ^24.3 || >=26`; vitest 5 requires `^22.12 || ^24 || >=26`.

## Version notes

- **Expo SDK 58** (`expo` 58.1.4) is the current stable release. `react`, `react-native` and the
  `expo-*` modules follow the SDK's bundled versions, which are not the newest on npm
  (`react-native` 0.88.2, not 0.89.1; `react` 19.3.0, not 19.3.1).
- **TypeScript 6.0.3**, not 7.x. `typescript-eslint` 8.76.0 supports only `typescript <6.1.0`.
  The Expo 58 template also uses `~6.0.3`.
- **Custom Dev Client**: `expo-dev-client`. LiveKit's WebRTC module is native, so Expo Go cannot
  run it. Builds go through `npx expo prebuild` / EAS development builds.
- **LiveKit Expo setup**: the `@livekit/react-native-expo-plugin` README requires
  `livekit-client`, `@livekit/react-native`, `@livekit/react-native-expo-plugin`,
  `@livekit/react-native-webrtc` and `@config-plugins/react-native-webrtc`. Both config plugins go
  in `app.json` `plugins`. `livekit-client` is a required peer of `@livekit/react-native`
  (`^2.20.0`).
- **Mobile tests**: `jest-expo` with `jest` (Expo docs). `jest-expo` 58 depends on Jest 30 and has
  a required peer `@react-native/jest-preset ^0.88.2`. It is pinned here so npm does not pick it.
- **Backend/shared tests**: `vitest` 5, whose `vite` peer is required (not optional), so `vite` is
  pinned explicitly.
- **Postgres client**: `pg` (+ `@types/pg`).
- **Additions beyond the original list**, so that the install needs only one approval:
  `@fastify/websocket` (the signaling WebSocket, needed by M1), `@types/node`, `typescript-eslint`
  and `@eslint/js` (TypeScript lint config), `vite` (vitest peer), `livekit-client` and
  `@config-plugins/react-native-webrtc` (LiveKit requires both), `@react-native/jest-preset`
  (jest-expo peer) and `@types/react`, `@types/jest`.
- **M1 additions (approved by the human on 2026-12-17, T-013):** `@livekit/rtc-node` 1.2.4 (root dev only: the T-011
  e2e joins a local LiveKit room from Node, publishes and subscribes audio and reads remote participant metadata;
  it ships prebuilt native binaries) and `expo-crypto` 58.0.9 (mobile: native CSPRNG `randomUUID` and
  `getRandomValues` for the install id on Hermes; the SDK-58 line).
- `pino` 10.4.0 satisfies Fastify 5.12's own `pino ^9.14.0 || ^10.1.0`, so the two share one copy.
- **Yaarian amendment (friends-first consent calls):** no package changes for Phase 0 or M1, which uses
  the in-app WebSocket for rings. Push is planned for a later milestone and needs its own manifest PR
  and install approval: ordinary push (`expo-notifications`), plus VoIP ringing through PushKit and
  CallKit (e.g. `react-native-voip-push-notification` + `react-native-callkeep` with their Expo
  config plugins). The shared contracts already lock down the payload shapes (`notifications.ts`).

## root (`projects/yaarian/package.json`, devDependencies; visible to the root ESLint config and `scripts/` only)

| package | version |
|---|---|
| typescript | 6.0.3 |
| eslint | 10.17.0 |
| @eslint/js | 10.0.1 |
| typescript-eslint | 8.76.0 |
| @livekit/rtc-node | 1.2.4 |
| @yaarian/shared | workspace:* |
| zod | 4.6.7 |
| pg | 8.23.1 |
| tsx | 4.23.16 |
| @types/node | 24.19.5 |
| @types/pg | 8.23.1 |

The last six are root declarations added by T-022 (no new package: each is the version already locked). npm hoisted them
to the root for `scripts/` (the e2e scripts import `@yaarian/shared`, `zod`, `pg`, `tsx`); pnpm's isolated layout does
not, so the root must declare what `scripts/` uses. `@types/node` and `@types/pg` are needed: `tsc -p scripts/tsconfig.json`
fails without them (TS2688 and TS7016, checked in a scratch copy).

## packages/shared (`@yaarian/shared`)

| package | version | kind |
|---|---|---|
| zod | 4.6.7 | dependency |
| typescript | 6.0.3 | dev |
| vitest | 5.1.2 | dev |
| vite | 8.4.4 | dev |
| @types/node | 24.19.5 | dev |

## services/backend (`@yaarian/backend`)

| package | version | kind |
|---|---|---|
| fastify | 5.12.10 | dependency |
| @fastify/websocket | 11.3.8 | dependency |
| pg | 8.23.1 | dependency |
| ioredis | 6.2.0 | dependency |
| livekit-server-sdk | 2.20.2 | dependency |
| zod | 4.6.7 | dependency |
| pino | 10.4.0 | dependency |
| @yaarian/shared | workspace:* | dependency |
| typescript | 6.0.3 | dev |
| tsx | 4.23.16 | dev |
| vitest | 5.1.2 | dev |
| vite | 8.4.4 | dev |
| @types/node | 24.19.5 | dev |
| @types/pg | 8.23.1 | dev |

`eslint` is used through the root devDependencies, so it is not repeated in each workspace.

## apps/mobile (`@yaarian/mobile`)

| package | version | kind |
|---|---|---|
| expo | 58.1.4 | dependency |
| expo-dev-client | 58.0.23 | dependency |
| react | 19.3.0 | dependency |
| react-native | 0.88.2 | dependency |
| @livekit/react-native | 3.2.0 | dependency |
| @livekit/react-native-webrtc | 150.2.0 | dependency |
| @livekit/react-native-expo-plugin | 1.2.0 | dependency |
| @config-plugins/react-native-webrtc | 15.0.2 | dependency |
| livekit-client | 2.26.3 | dependency |
| react-native-safe-area-context | 5.11.1 | dependency |
| expo-secure-store | 58.0.4 | dependency |
| expo-crypto | 58.0.9 | dependency |
| zod | 4.6.7 | dependency |
| @yaarian/shared | workspace:* | dependency |
| typescript | 6.0.3 | dev |
| @types/react | 19.3.4 | dev |
| jest | 30.5.2 | dev |
| jest-expo | 58.0.17 | dev |
| @types/jest | 30.0.0 | dev |
| @react-native/jest-preset | 0.88.2 | dev |

## Docker images (`infra/docker-compose.yml`, local development only)

| image | tag |
|---|---|
| livekit/livekit-server | v1.14.1 |
| postgres | 16.16-alpine |
| redis | 7.4.12-alpine |

The tags were checked against the Docker Hub API on 2026-12-16. We could not read a digest without pulling. Pin
`@sha256:` digests once the human approves the first pull.

## Install

CI and agents run, from `projects/yaarian/`:

```
pnpm install --frozen-lockfile
```

`pnpm-lock.yaml` is committed (the pre-commit secret and large-file hooks exclude it); it replaced
`package-lock.json` in T-022 and resolves the same name@version and integrity set (`scripts/lockfile-diff.mjs`).
All workspaces share one content-addressable store (`pnpm store path`, normally
`~/.local/share/pnpm/store`); `node_modules` files are hard links into it, so **never modify files under
`node_modules`**. Adding a package: `pnpm add --save-exact --filter <workspace> <pkg>@<exact version>`, under the
PROJECT.md "Dependencies" rules.

Size: the direct packages above total about 93 MB unpacked (sum of `npm view <pkg>
dist.unpackedSize`). The full transitive tree (React Native, Expo, Jest, Vite) measures about 0.86 GB of npm
`node_modules` per worktree (T-022); with pnpm the store holds one copy.

## Install guards (pnpm 11, `pnpm-workspace.yaml`)

pnpm 11 reads only auth and registry settings from `.npmrc` and only `pnpm_config_*` from the environment, so the old
`.npmrc` guard lines and the `NPM_CONFIG_*` agent environment no longer guard pnpm. The committed
`pnpm-workspace.yaml` does, and `node scripts/check-pnpm-guards.mjs` (a CI step) asserts the values pnpm resolves:

- `minimumReleaseAge: 20160` (14 days) with `minimumReleaseAgeStrict`; `saveExact`; registry only: no `.pnpmfile.*`, no
  `pnpmfile`, `globalPnpmfile` or `configDependencies` setting (checked in the raw files before pnpm runs and as pnpm
  resolves them; the raw-file rejection stops the guard BEFORE any pnpm call, so a rejected hook is never loaded (fix pass 3: only plain YAML keys and values are accepted in `pnpm-workspace.yaml`, so escapes, aliases, anchors, tags and complex keys are refused, and so is any `pnpm_config_*pnpmfile` or `*config_dependencies` environment variable in any case; `scripts/pnpm-guard-static.mjs`), and the
  messages name the setting, not a path), no `overrides`, no scoped (`@scope:registry`, `registries`, `namedRegistries`) route in project,
  workspace or user config (pnpm's built-in `@jsr` route is allowed and no locked package uses it), every locked scope
  resolves to `https://registry.npmjs.org/`, every lockfile `resolution` is an integrity hash. Scripts and CI use pnpm
  as resolved here, so a hook or a registry route cannot be added unnoticed (F-T-022-401, F-T-022-402).
- **Pinned config bytes (fix pass 4, D-096, F-T-022-402).** The guard also pins the exact bytes of `pnpm-workspace.yaml`
  and `.npmrc` (sha256 in `PINNED_CONFIG_SHA256`, `scripts/pnpm-guard-static.mjs`): ANY change, even a comment or a
  blank line, fails CI until the same PR updates the matching digest, so a human reviews the change to those two files and
  the digest together. How: after the reviewed edit run `sha256sum pnpm-workspace.yaml .npmrc` (nothing else changes)
  and paste the new digest(s); removing an entry from `minimumReleaseAgeExclude` is such an edit. Next to the pin,
  `lockfileDir` and every `pnpmfile`, `globalPnpmfile` and `configDependencies` setting (any case or kebab spelling) are
  refused outright in both files, in the environment (`pnpm_config_*`, `npm_config_*`, any case), and in the user and
  global pnpm config (`$XDG_CONFIG_HOME/pnpm`, `~/.config/pnpm`, `~/.npmrc`, read as text, never through pnpm); `${...}`
  references in the two files are refused. All of this runs before the first pnpm call. The guard's output names settings
  only (no path, registry host or stack trace); `scripts/check-pnpm-guards.mjs` is a thin entry that turns any other error
  into one fixed line. The one pnpm call before the guard is the installer's `pnpm --version`, which runs OUTSIDE the
  project (pnpm loads a configured pnpmfile even for `--version` when it runs inside a project;
  `scripts/pnpm-guard-pins.test.mjs` shows both).
- **The lockfile parser is strict (F-T-022-804).** `scripts/verify-lock-signatures.mjs` fails with the line number on any
  `packages:` line that is not a plain package header (a trailing comment, other quoting, spacing) and on any header
  without an integrity-only resolution, and checks `parsed entries == package header lines` (1154 of 1154), so no
  locked package can drop out of the signature or build-decision check.
- **No comment lines in the lockfile, and pnpm's own count (fix pass 5, D-098, F-T-022-901).** A comment line at any
  position of `pnpm-lock.yaml` (column 0 or indented, in any section) makes `scripts/verify-lock-signatures.mjs` fail with
  the line number: a column-0 comment used to end a `packages:` section for both the entry parser and its header count and
  drop the entries after it (1153 of 1153). After the guard has passed (CI order), the script also runs
  `pnpm ls -r --depth Infinity --lockfile-only --json` and requires the packages pnpm itself lists (aliases under their real
  name, workspace links skipped) to be exactly the project entries it verified (1136 here; the other 18 of the 1154 are pnpm's
  own `packageManagerDependencies` closure, which pnpm does not list: for those the no-comment rule, the strict parser and the
  header count apply). The lockfile is not byte-pinned (it changes legitimately); `pnpm-workspace.yaml` and `.npmrc` stay pinned.

### Known limit: the user's own global pnpm config (F-T-022-902, D-098)

The guard reads the user and global pnpm config (`$XDG_CONFIG_HOME/pnpm`, `~/.config/pnpm`, `~/.npmrc`) as text and refuses a
`globalPnpmfile` there. That text check can be bypassed by a YAML-escaped key (`"globalPnpm\x66ile"`) or by a global config
file over 1 MiB, and then pnpm would load that global hook inside the guard. This is NOT fixed: the user's own global pnpm
config is outside the repository trust boundary (anyone who can write it can already run code as that user without pnpm).
Repository-controlled routes (project files, `lockfileDir`, environment spellings) are covered by the pins and the guard.
Tracked as a MINOR backlog item.
- **Both npm audits must exit 0 (F-T-022-802)** before the parity step reads any output, and the D-072 installed-build
  check runs on the hoisted tree the parity step installs too (F-T-022-801).
- `ignoreScripts: true` is the real block and never changes. `allowBuilds` lists `esbuild`, `@parcel/watcher` and
  `fsevents` as `false` (reviewed, never run); an entry set to `true` or an unreviewed entry needs the human. Gates
  (F-T-022-405, D-072): the guard fails if any of the three decisions is removed or not `false`;
  `scripts/verify-lock-signatures.mjs` fails BEFORE install if any locked project package whose registry manifest
  declares a lifecycle script has no `false` decision; `scripts/check-installed-builds.mjs` fails AFTER every install if
  an installed script-declaring package has no decision or is not listed by pnpm as a pending (not run) build.
  D-072 replaced the spec's "removing an allowed build fails the install" test by this check, which now runs in CI on
  every install. Why the install itself does not fail: `ignoreScripts: true` short-circuits build handling, so pnpm's
  own `strictDepBuilds`/`allowBuilds` layer is untested; the explanation in the first version of this file (no
  `requiresBuild` markers) was probably wrong, since lockfile v9 never records them.
- `pmOnFail: error` (pnpm never downloads another pnpm), `verifyDepsBeforeRun: error`, `verifyStoreIntegrity`.
- `trustPolicy: no-downgrade` is left off (D-031 recommendation a); the flagged packages are recorded below.
- **Which step covers what (F-T-022-407).** `pnpm audit signatures` is a second opinion only: it verifies 951 of the 1039
  installed name@version. The gating coverage is (1) `scripts/verify-lock-signatures.mjs`, before install: the registry
  ECDSA signature of EVERY lockfile entry (1154, both lockfile documents) against the LOCKFILE integrity, which ties
  signature, lockfile and installed bytes for all 1039; and (2) `scripts/npm-signature-parity.mjs`, after install:
  `npm audit signatures` over a hoisted copy of the same lockfile audits every installed copy (1120, 0 invalid, 0
  missing) and checks provenance attestations (305 attested name@version, set equal to the npm baseline's 306 minus
  `react@19.3.1`, D-048; sha256 pinned in the script).
- **Parity counts (F-T-022-406, closed by D-081).** The T-022 acceptance 5 baseline counts (1350 audited / 1350 signed /
  370 attested) are copies in npm's layout. The same 1039 name@version installed by pnpm's hoisted layout are 1120 / 1120 /
  323 copies (npm layout measured the same way: 1349 copies, 64 versions with more than one copy; pnpm hoisted: 1120
  copies, 39 versions with more than one copy), so equal copy counts cannot hold from this lockfile. The human approved
  the version-level check instead (D-081): the SET of attested name@version equals the npm baseline minus `react@19.3.1`,
  every installed copy is audited, and the copy counts are pinned for this layout as a regression guard. Evidence:
  `ship/reports/review-artifacts/T-022/23-406-layout-evidence.txt`.
- **Updating the recorded parity numbers (F-T-022-502).** `EXPECTED` in `scripts/npm-signature-parity.mjs` describes THIS
  lockfile, so any add, bump or removal of a package fails the parity step until it is updated in the same PR. After the
  first update "equal to the npm baseline minus react@19.3.1" no longer holds; the check means "equals what was recorded
  from the lockfile at review", and the review of that PR is what ties the new numbers to the new dependencies. Procedure:
  (1) change dependencies with `pnpm add --save-exact` as usual; (2) run `node scripts/check-pnpm-guards.mjs` and
  `node scripts/verify-lock-signatures.mjs`, which must pass first; (3) run
  `PARITY_SCRATCH_PARENT=<worktree>/data/parity node scripts/npm-signature-parity.mjs` and read the `observed (hoisted
  pnpm layout)` line it prints (it fails with that line and a pointer here while the numbers are stale); (4) accept the
  new values ONLY if `invalid` and `missing` are 0 and every new attested name@version is a package you added or
  bumped, then copy `auditedCopies`, `signatureCopies`, `attestedCopies`, `attestedUniqueCount`, `attestedSha256` and
  `installedDistinct` into `EXPECTED`, and update the numbers quoted above; (5) list the delta (copies, distinct,
  attested added and removed) in the PR's Dependency report. The script also checks the SET of installed name@version:
  each one must be a project entry of `pnpm-lock.yaml`, so an install can never add a package that the lockfile lacks.
  Clean up with `agent-scratch-clean data/parity`.
- **pnpm itself.** `package.json` `packageManager` pins `pnpm@11.29.0+sha512.<hex>`. CI does not use `pnpm/action-setup`
  (it strips the digest and self-updates by version): `scripts/install-pinned-pnpm.mjs` downloads the registry archive,
  compares its sha512 with the committed pin and installs THAT archive (F-T-022-404). Locally, either do the same
  (`PNPM_INSTALL_DIR=<worktree>/data/pinned-pnpm node scripts/install-pinned-pnpm.mjs`, then put
  `<dir>/node_modules/.bin` first on `PATH`) or use corepack with `COREPACK_HOME=<worktree>/data/corepack` and
  `COREPACK_DEFAULT_TO_LATEST=0`; corepack checks the sha512 only when it first downloads a version and trusts its cache
  afterwards, so a cache is verified again by running the installer script (F-T-022-305). Never run `pnpm` outside
  `projects/yaarian` without these set: corepack would otherwise fetch the latest pnpm.

### `minimumReleaseAgeExclude` (D-051, expires 2026-12-31)

pnpm 11 re-checks the age floor on every install, including `--frozen-lockfile`. The converted lockfile pins 169
versions (the same ones main's `package-lock.json` already pinned and npm already installed) that were younger than 14
days at migration time, so `pnpm-workspace.yaml` lists exactly those 169 `name@version` entries in
`minimumReleaseAgeExclude`. No new exposure: all were already locked and installed. The floor still applies to every
add or bump. `scripts/check-pnpm-guards.mjs` asserts every entry is an exact `name@version` present in the lockfile and
FAILS once 2026-12-31 has passed while the list is non-empty (`scripts/pnpm-guard-exclude.test.mjs` proves both with a
fake date). By then all entries are at least 14 days old: delete the list in a small PR.

Lockfile membership is not approval (F-T-022-403): the entries must also be a duplicate-free SUBSET of the approved set,
committed sorted in `scripts/approved-release-age-exclude.txt` (the D-045 101 from `02-pnpm-import.txt` plus the D-048 68
from `12-experiment-extra-68-young-versions.txt`; digest pinned in `scripts/pnpm-guard-exclude.mjs`). An added or
duplicate entry fails, removing entries passes, and changing the approved list needs a new human decision.

### `trustPolicy: no-downgrade` probe result (D-031, F-T-022-408)

Probed 2026-12-19 in a scratch copy with `trustPolicy: no-downgrade` added to `pnpm-workspace.yaml` and
`pnpm install --frozen-lockfile`: one lockfile entry is flagged, `pino@9.14.0` ("High-risk trust downgrade ... possible
package takeover", `ERR_PNPM_TRUST_DOWNGRADE`). The same version is pinned by main's `package-lock.json` and installed
by npm today. Per D-031 (a) the policy stays off; the flagged list is exactly `pino@9.14.0`. Log:
`ship/reports/review-artifacts/T-022/24-trustpolicy-probe.txt`.

### react 19.3.0 and react-dom's unmet peer (D-048, D-052)

npm hoisted `react@19.3.1` at the root for `react-dom`'s peer while `apps/mobile` pins `react` 19.3.0; pnpm keeps 19.3.0
only (the one documented difference from main's resolved set, `scripts/lockfile-diff.mjs`). `react-dom@19.3.1` declares
peer `react ^19.3.1`, which 19.3.0 does not satisfy, so `peerDependencyRules.allowedVersions` has exactly one entry,
`"react-dom>react": "19.3.0"` (asserted by the guard script). `react-dom` is only a peer of `@livekit/components-react`
and is not used by the native app: the Metro bundle (747 sources, 753 modules) contains no `react-dom` module and no
`@livekit/components-react` module. Remove the entry when the app's `react` pin moves to 19.3.1.
