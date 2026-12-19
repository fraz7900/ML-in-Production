# T-022 conversion run (D-045 (a)): override command and result (2026-12-19)

## The one-off override (uncommitted, nothing in the repo)

Scratch global pnpm config `<worktree>/data/pnpm-conf/pnpm/config.yaml` (git-ignored `data/`), content: a single key,
`minimumReleaseAgeExclude`, with exactly the 101 `name@version` entries parsed from `02-pnpm-import.txt`
(`grep -oE '^  \S+@[0-9][^ ]* was published' | sort -u`, 101 lines). Nothing else. Verified with
`pnpm config get minimumReleaseAgeExclude` (101 entries) and `pnpm config get minimumReleaseAge` (still 20160).

Command (from `<worktree>/projects/yaarian`, `package-lock.json` = main's, byte-identical):

    COREPACK_HOME=<worktree>/data/corepack XDG_CONFIG_HOME=<worktree>/data/pnpm-conf pnpm import

Log: `10-pnpm-import-conversion.txt` (exit 0). The committed `pnpm-workspace.yaml` keeps `minimumReleaseAge: 20160`
and `minimumReleaseAgeStrict: true` and has no `minimumReleaseAgeExclude`.

## Result: lockfile-diff.mjs exits 1 (70 differences), so the lockfile is NOT committed

`node scripts/lockfile-diff.mjs --npm <main package-lock.json> --pnpm pnpm-lock.yaml`:

    npm: 1137 name@version; pnpm: 1137 (+17 only for pnpm itself)
    only-in-npm: 70   only-in-pnpm: 70   integrity-mismatch: 0   direct-mismatch: 0   link-mismatch: 0

(`link-mismatch` was 2 before a fix in lockfile-diff.mjs: npm links every workspace into the root `node_modules`;
only links some importer declares are compared now. That is a script false positive, unrelated to the blocker.)

Cause: the 101 listed in `02-pnpm-import.txt` were only the versions that had NO mature alternative in their range
(the error fires only then). For a range that has a mature version, pnpm silently picks the newest MATURE version
instead of the locked younger one. 68 locked versions are younger than the 2026-12-05 cutoff and were swapped for
older ones (`12-experiment-extra-68-publish-dates.txt`: e.g. @babel/core 7.29.20 -> 7.29.17, metro* 0.87.4 -> 0.87.3,
ws 8.23.3 -> 8.23.1, node-forge 1.4.5 -> 1.4.4, jose 6.3.1 -> 6.3.0, js-yaml 4.3.3 -> 4.3.2, 3.15.3 -> 3.15.2). 2 more
(react@19.3.1, regjsgen@0.9.0) are mature but changed: regjsgen is a cascade (regexpu-core 6.6.0 is one of the 68;
its replacement needs regjsgen 0.8.x); react@19.3.1 is a peer-resolution difference (see below).
Every differing package is an older version than main's, never newer or new; none has an integrity mismatch.

## Scratch experiment (data only, not the deliverable)

In a scratch copy (`data/exp1`), the same import with the 101 plus those 68 versions (169 entries) leaves ONE diff
(`12-experiment-169-exclude-lockfile-diff.txt`): `only-in-npm: react@19.3.1`.
In main's npm lockfile the hoisted root `node_modules/react` is 19.3.1 (it satisfies the `react-dom ^19.3.1` peer),
while `apps/mobile` pins react 19.3.0. pnpm's peer resolution gives that consumer 19.3.0 (and prints a peer warning),
so no 19.3.1 is locked. That is a resolver difference, not an age problem; it cannot be removed by an exclude list.
