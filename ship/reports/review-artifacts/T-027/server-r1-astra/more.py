from pathlib import Path
safety = Path(__file__).resolve().parent / "projects/yaarian/services/backend/src/safety"
route = (safety / "unfriend.ts").read_text()
old = "if (!still || still.removed_at) return;"
assert old in route
(safety/"bare-copy.ts").write_text(route.replace(old,old+"""
  if (await one(db, 'SELECT 1 FROM friendships WHERE id=$1 AND chat_erased_at IS NOT NULL',[id])) return;
"""))
test = (safety/"erase/last-step.test.ts").read_text()
(safety/"erase/probe-bare.test.ts").write_text('import {vi} from "vitest";\nvi.mock("../unfriend.js",()=>import("../bare-copy.js"));\n'+test)

