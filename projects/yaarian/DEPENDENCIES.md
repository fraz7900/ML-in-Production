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

- `minimumReleaseAge: 20160` (14 days) with `minimumReleaseAgeStrict`; `saveExact`; registry only
  (`blockExoticSubdeps`, no `.pnpmfile`, no `overrides`, every lockfile `resolution` is an integrity hash).
- `ignoreScripts` and `strictDepBuilds`; `allowBuilds` lists `esbuild`, `@parcel/watcher` and `fsevents` as `false`
  (reviewed, never run). An entry set to `true` needs the human. Measured in T-022: the converted lockfile has no
  `requiresBuild` markers, so `strictDepBuilds` and `allowBuilds` are inert today (removing an entry does not fail the
  install). The real block is `ignoreScripts: true` (asserted by the guard script): after an install esbuild's
  `postinstall` has not run (`bin/esbuild` is still the 9,350-byte JS stub) and `@parcel/watcher` has no `build/`.
- `pmOnFail: error` (pnpm never downloads another pnpm), `verifyDepsBeforeRun: error`, `verifyStoreIntegrity`.
- `trustPolicy: no-downgrade` is left off (D-031 recommendation a); the flagged packages are recorded below.
- CI also runs `pnpm audit signatures` and `scripts/npm-signature-parity.sh` (npm's attestation check over a hoisted
  copy of the same lockfile). It compares the SET of attested name@version, not instance counts (npm audits every
  installed copy: baseline 1350 / 1350 / 370 copies; npm and pnpm place duplicates in different numbers of
  directories): 306 unique attested in the npm baseline, 305 under pnpm, the difference being exactly `react@19.3.1`
  (D-048, below).

### `minimumReleaseAgeExclude` (D-051, expires 2026-12-31)

pnpm 11 re-checks the age floor on every install, including `--frozen-lockfile`. The converted lockfile pins 169
versions (the same ones main's `package-lock.json` already pinned and npm already installed) that were younger than 14
days at migration time, so `pnpm-workspace.yaml` lists exactly those 169 `name@version` entries in
`minimumReleaseAgeExclude`. No new exposure: all were already locked and installed. The floor still applies to every
add or bump. `scripts/check-pnpm-guards.mjs` asserts every entry is an exact `name@version` present in the lockfile and
FAILS once 2026-12-31 has passed while the list is non-empty (`scripts/pnpm-guard-exclude.test.mjs` proves both with a
fake date). By then all entries are at least 14 days old: delete the list in a small PR.

### react 19.3.0 and react-dom's unmet peer (D-048, D-052)

npm hoisted `react@19.3.1` at the root for `react-dom`'s peer while `apps/mobile` pins `react` 19.3.0; pnpm keeps 19.3.0
only (the one documented difference from main's resolved set, `scripts/lockfile-diff.mjs`). `react-dom@19.3.1` declares
peer `react ^19.3.1`, which 19.3.0 does not satisfy, so `peerDependencyRules.allowedVersions` has exactly one entry,
`"react-dom>react": "19.3.0"` (asserted by the guard script). `react-dom` is only a peer of `@livekit/components-react`
and is not used by the native app: the Metro bundle (747 sources, 753 modules) contains no `react-dom` module and no
`@livekit/components-react` module. Remove the entry when the app's `react` pin moves to 19.3.1.
