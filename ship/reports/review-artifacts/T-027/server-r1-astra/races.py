"""Run at the worktree root after prepare.py. The only injected change is in the review copy."""
from pathlib import Path
safety = Path(__file__).resolve().parent / "projects/yaarian/services/backend/src/safety"
races = (safety / "unfriend-races.test.ts").read_text()
mock = """
import { vi } from "vitest";
const lost = vi.hoisted(()=>new Set<string>());
vi.mock("../rooms/media.js",async original => {
  const media = await original();
  return {...media, queueRoomCleanup: async (db, deliver, services, id, ...rest) => {
    const waiting = await db.query("SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))");
    if (waiting.rowCount) {
      lost.add(id);
      return false;
    }
    return media.queueRoomCleanup(db,deliver,services,id,...rest);
  }};
});
"""
end = 'expect(await w.callState(pair.callId)).toBe("ended");'
assert end in races
races = races.replace(end, end + """
    expect(lost.has(pair.callId)).toBe(true); // verify the fault fired in every such race
""",1)
(safety/"probe-waiter.test.ts").write_text(mock + races)
(safety/"probe-control.test.ts").write_text(mock + (safety/"unfriend.test.ts").read_text())

