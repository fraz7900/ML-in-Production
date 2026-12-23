#!/bin/bash
# The author's delays on correct code: the executable starts 12 s late; every migration run is 6 s late.
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r1
if [ ! -d "$base/latestart" ]; then
  cp -r "$base/head" "$base/latestart"
  cp -r "$base/head" "$base/latemig"
  python3 -I - "$base" <<'PY'
import sys
from pathlib import Path
base = Path(sys.argv[1])
index = base / "latestart/services/backend/src/index.ts"
index.write_text("await new Promise((resolve) => setTimeout(resolve, 12_000)); // SLOW\n" + index.read_text())
db = base / "latemig/services/backend/src/db.ts"
old = "  for (const file of await migrationFiles(directory)) {\n"
text = db.read_text()
assert text.count(old) == 1
db.write_text(text.replace(old, "  await new Promise((resolve) => setTimeout(resolve, 6_000)); // SLOW\n" + old))
PY
fi
{ bash "$base/go.sh" latestart successive src/pr139-r2-repro.test.ts; bash "$base/go.sh" latemig preserves src/consent-migration.test.ts; } &
bash "$base/go.sh" latestart "1401|three consent" src/pr139-r3-repro.test.ts &
wait
