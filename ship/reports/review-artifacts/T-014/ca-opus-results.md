# T-014 Contract A (PR #90) · Opus second review artifacts

Reviewed head 9fc96af, base main 341bcc9, tests-first commit 4f5e9cd.

## How to reproduce

Run in a scratch copy of `projects/yaarian/packages/shared` (src, package.json, a tsconfig extending
`projects/yaarian/tsconfig.base.json`, `node_modules` symlinked to `projects/yaarian/node_modules`):

1. `git show 341bcc9:projects/yaarian/packages/shared/src/calls.ts > src/calls.main.ts`
2. Copy `ca-opus-equiv.test.ts` to `src/equiv.test.ts`.
3. `tsc -p tsconfig.json` (type-level proof), then `vitest run src/equiv.test.ts` (runtime proof).
4. Mutations: `python3 -I ca-opus-mutate.py <head calls.ts copy> <scratch src/calls.ts> <vitest bin> <scratch root> [names...]`.

## Results

- Tests first: the head test file against main's calls.ts (identical to 4f5e9cd's): 15 of 22 fail; at head 22 pass.
- Type level (tsc clean): `Call`, `z.input<Call>`, `RingingCall`, `typeof Call`, `typeof RingingCall` and `CallAction`
  are exactly equal between head and main. `CallView` = `Call` plus `acceptedByThisSession?: boolean`, no other key.
- Runtime: on 161 generated inputs head and main `Call`, `RingingCall` and `CallAction` give identical success, data
  and issues (codes, paths, messages, order). JSON schema, shape keys and check count of `Call` are equal. `CallView`
  without the marker gives the same result and issues as main `Call` on every input. The equivalence test is
  sensitive: changing a refinement message or `> 0` to `>= 0` fails it.
- Exports: calls.ts adds only `CallView` (value and type), `CALL_VIEW_HEADER`, `CALL_VIEW_HEADER_VALUE`. The helpers
  and messages are module-private.
- Mutations against calls.view.test.ts: 22 run, 20 killed. Survivors:
  - M17 (`ringExpiresAt` optional in CallView): equivalent in outcome, the ring-window refinement still rejects
    a missing value (Date.parse(undefined) is NaN). Not a finding.
  - M22 (CallView `state` widened to `z.string()`): survives. No test feeds CallView a state outside CallState.
    F-T-014-401 (MINOR).
- Checks at head: `npm ci --ignore-scripts`, typecheck, lint, `npm run test:m1` (shared 288, backend 177) pass;
  CI `check (3.11)`, `check (3.12)`, `yaarian` green. DB tests not run locally (no backend change in this slice).
