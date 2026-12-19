# T-022 conversion run, D-048 (a): the exact one-off override (2026-12-19)

Replaces the 101-entry run in `10-conversion-override-and-result.md` (that run was not committed).

## Override (uncommitted; nothing in the repo)

Scratch global pnpm config `<worktree>/data/pnpm-conf/pnpm/config.yaml` (git-ignored `data/`): one key,
`minimumReleaseAgeExclude`, exactly 169 `name@version` entries =
the 101 of `02-pnpm-import.txt` (D-045) + the 68 of `12-experiment-extra-68-young-versions.txt` (D-048); `sort -u`
of the two lists equals the 169 lines used (checked with `diff`). Nothing else. `pnpm config get
minimumReleaseAgeExclude` shows 169 entries and `pnpm config get minimumReleaseAge` still 20160.

Command, from `<worktree>/projects/yaarian` (with `package-lock.json` byte-identical to main's):

    COREPACK_HOME=<worktree>/data/corepack XDG_CONFIG_HOME=<worktree>/data/pnpm-conf pnpm import

Log: `20-pnpm-import-169.txt` (exit 0). The same command was run a second time after the 6 root declarations were
added to `package.json` (see `21-lockfile-diff-169.txt`). The committed `pnpm-workspace.yaml` has no
`minimumReleaseAgeExclude`, and `minimumReleaseAge: 20160` / `minimumReleaseAgeStrict: true` are unchanged.

## react-dom peer range (the D-048 deviation)

`react-dom@19.3.1` declares `peerDependencies: { react: ^19.3.1 }` (pnpm-lock.yaml packages section; npm lock the same).
pnpm resolves it to `react-dom@19.3.1(react@19.3.0)`, so that peer range is NOT satisfied by 19.3.0:
`pnpm peers check` reports `apps/mobile: unmet peer react, installed 19.3.0, wanted ^19.3.1 (react-dom@19.3.1)`.
`react-dom` enters only as the auto-installed non-optional peer of `@livekit/components-react` (`react-dom >=18`);
`expo` and `@expo/router-server` list it as an optional peer. Nothing in the native app imports `react-dom`.
npm reached the same pairing by hoisting a second `react@19.3.1` at the root. This means the reviewer condition in D-048
("react-dom's peer range allows 19.3.0") is not met on the declared range; the run-time effect is tested below.
