#!/usr/bin/env bash
# Run from review root with npm ci and shared build. Expected red on HEAD, green with 'fixed'.
set -eu
out=$PWD/data/r2-late-probe
mkdir -p data
mkdir "$out"
trap 'agent-scratch-clean "$out"' EXIT
git archive 1d38f4385803cd20a3554ae8efdb968037cc98e4 projects/yaarian/services/backend projects/yaarian/tsconfig.base.json | tar -x -C "$out"
ln -s "$PWD/projects/yaarian/node_modules" "$out/projects/yaarian/node_modules"
(
cd "$out/projects/yaarian/services/backend"
python3 - "${1:-head}" <<'PY'
from pathlib import Path
p=Path("src/cleanup-call-lock-mode.test.ts")
s=p.read_text().replace('s.start(() => retryRoomCleanup(', 's.start(async () => { await new Promise(resolve => setTimeout(resolve, 5200)); return retryRoomCleanup(').replace('undefined }));','undefined }); });')
a=s.index('    await s.until')
b=s.index('    try {',a)
c=s.index('    } finally {',b)
d=s.index('    }\n',c)+6
wait=s[a:b]
body=s[b:c].replace('    try {\n','    try {\n'+wait) if __import__('sys').argv[1]=='fixed' else wait+s[b:c]
p.write_text(s[:a]+'''    try {
'''+body+s[c:d]+'''    } catch (error) {
      expect(String(error)).toContain("timed out after 5000");
      try {
        const ended = await Promise.race([repair.promise.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 1500))]);
        console.log({probing, ended});
        expect(ended).toBe(true);
      } finally {
        releaseProbe();
        await repair.promise;
      }
    }
'''+s[d:])
PY
../../node_modules/.bin/vitest run src/cleanup-call-lock-mode.test.ts
)
