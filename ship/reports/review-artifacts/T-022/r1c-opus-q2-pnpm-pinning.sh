#!/usr/bin/env bash
# T-022 round-1 Opus second review (r1c), Q2 and F-T-022-301/-305: which pnpm actually runs, and whether the sha512 pin
# in `packageManager` is enforced. Read-only: prints versions and file contents; downloads nothing (the default corepack
# home is only read; `pnpm --version` and a refused `pnpm -C ... ls` are the only pnpm calls under it).
# Usage, from the root of a worktree at the PR head: bash r1c-opus-q2-pnpm-pinning.sh
set -uo pipefail
scrub() { sed -e "s#$HOME#~#g"; }
default_home="${XDG_CACHE_HOME:-$HOME/.cache}/node/corepack"

echo "== 1. corepack default home (no COREPACK_HOME set by the PR): cached pnpm versions and lastKnownGood"
ls "$default_home/v1/pnpm" | scrub
cat "$default_home/lastKnownGood.json" | scrub; echo
echo "== registry publish dates and lifecycle scripts"
for v in 11.29.0 12.30.1; do
  curl -s "https://registry.npmjs.org/pnpm/$v" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const sc=j.scripts||{};console.log(j.version,"preinstall:",sc.preinstall??"-","postinstall:",sc.postinstall??"-")})'
done
curl -s https://registry.npmjs.org/pnpm | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const t=JSON.parse(s).time;for(const v of ["11.29.0","12.30.1"])console.log(v,"published",t[v])})'

echo "== 2. which pnpm runs, by directory (COREPACK_HOME unset)"
(unset COREPACK_HOME; printf 'worktree root (no packageManager): '; pnpm --version)
(unset COREPACK_HOME; cd projects/yaarian && printf 'projects/yaarian (packageManager pin): '; pnpm --version)
(unset COREPACK_HOME; printf 'worktree root, pnpm -C projects/yaarian ls: '; pnpm -C projects/yaarian ls --depth 0 2>&1 | grep -m1 -oE 'ERR_PNPM_[A-Z_]+|configured to use [0-9.]+ of pnpm. Your current pnpm is v[0-9.]+'; echo)

echo "== 3. corepack reuses a cached version folder without re-checking the pinned hash"
cp_lib="$(dirname "$(readlink -f "$(command -v corepack)")")/lib/corepack.cjs"
grep -n -A10 '^async function installVersion' "$cp_lib" | sed -n '1,14p' | scrub
echo "== cached 11.29.0 hash recorded by corepack vs the pin"
node -e 'const fs=require("fs");console.log("cache :",JSON.parse(fs.readFileSync(process.argv[1],"utf8")).hash)' "$default_home/v1/pnpm/11.29.0/.corepack"
node -e 'console.log("pin   :","sha512."+require("./projects/yaarian/package.json").packageManager.split(".").pop())'

echo "== 4. CI: pnpm/action-setup v6.1.1 strips the +sha512 and self-updates by version"
gh api "repos/pnpm/action-setup/contents/src/install-pnpm/run.ts?ref=73e46992e05b19abd31f2f3c20e0e7370d762115" -q .content | base64 -d | grep -n -B1 -A3 "Strip the integrity hash"
