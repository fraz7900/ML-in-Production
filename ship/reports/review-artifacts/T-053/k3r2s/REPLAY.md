# Astra staff review

Use a review worktree with the locked dependencies available. Put the saved files for the task in data/k3r2s at its root. At each named head build with npm run build:shared in projects/yaarian. Run the selected command from the root. Use only an available local PostgreSQL instance where yaarian_k3r2s_test does not exist. The runner creates and drops that database, and runs one worker. Failed assertions are the reproductions.

## T-053 K3e at 8fa069b5

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/run.mjs replay batch probe-own

## T-053 K3f and K3g at 8d9319ae

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/run.mjs replay batch probe-g

## T-055 b2 at 01803ec2

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/run.mjs replay batch probe-b
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/width.mjs

The width check uses the real confirmation and models a terminal with single-column marks. The stale-account check registers the successor through the application and uses a fixture to set matching text. The deletion tests use the account deletion route. The staff menu uses a stand-in terminal.
