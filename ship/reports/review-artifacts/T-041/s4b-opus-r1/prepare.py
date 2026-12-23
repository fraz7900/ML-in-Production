"""Prepare the scratch copies: the candidate fix, and the author's friend recording with my extra cases (base and head)."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
AUTHOR = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s4b-friend-compare/s4b-friend-record.test.ts")


def swap(path: Path, old: str, new: str) -> None:
    text = path.read_text()
    if new in text:
        return
    assert text.count(old) == 1, (path, old, text.count(old))
    path.write_text(text.replace(old, new))


# 1. The fix that finding 701/702 proposes: an ended call that is not a friend call is final, so the plain read refuses it.
swap(HERE / "fix/src/rooms/mint-precheck.ts", "  if (due) return { snapshot, due };\n",
     "  if (due) return { snapshot, due };\n"
     "  if (call.kind !== \"friend\" && call.state !== \"accepted\") throw new HttpError(403, \"not_accepted\", true);\n")
probe = (HERE / "head/src/zz-refusal-path.test.ts").read_text()
(HERE / "fix/src/zz-refusal-path.test.ts").write_text(probe)

# 2. The friend recording, extended.
text = AUTHOR.read_text()
text = text.replace(
    "        cache: reply.headers[\"cache-control\"] ?? null, sql: log };",
    "        cache: reply.headers[\"cache-control\"] ?? null, headers: Object.keys(reply.headers).sort(), length: reply.statusCode === 200 ? 0 : reply.headers[\"content-length\"],\n"
    "        line: ((globalThis as any).zzLog as string[]).filter((l) => l.includes(\"/token\")).map((l) => { const { duration, ...rest } = JSON.parse(l); return rest; }), sql: log };")
text = text.replace("      log = [];\n      watched = role.appName;", "      log = [];\n      (globalThis as any).zzLog = [];\n      watched = role.appName;")
extra = '''
  const both = (...changes: Change[]): Change => async (c) => { for (const change of changes) await change(c); };
  const ended: Change = (c) => sql("UPDATE calls SET state = 'ended' WHERE id = $1", [c.callId]);
  const otherSession: Change = (c) => sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [c.callId]);
  const cleanup: Change = (c) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [c.callId]);
  const late: Change = (c) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
    accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '239 minutes' WHERE id = $1`, [c.callId]);
  it("extra: a reason on a call in another state", async () => {
    for (const [reason, change] of reasons) {
      await mint(`${reason} + ended`, { by: "caller", before: both(change, ended) });
      await mint(`${reason} + ended, callee`, { by: "callee", before: both(change, ended) });
      await mint(`${reason} + ringing`, { by: "caller", ring: true, before: change });
      await mint(`${reason} + ringing, callee`, { by: "callee", ring: true, before: change });
      await mint(`${reason} + other session`, { by: "callee", before: both(change, otherSession) });
      await mint(`${reason} + past the deadline`, { by: "caller", before: both(change, late) });
      await mint(`${reason} + cleanup`, { by: "caller", before: both(change, cleanup) });
      await mint(`${reason} + cleanup during the probe`, { by: "caller", before: change, during: undefined as never });
    }
  });
  it("extra: two reasons at once, so that the order shows", async () => {
    for (const [i, [a, first]] of reasons.entries()) for (const [b, second] of reasons.slice(i + 1)) {
      await mint(`${a} + ${b}`, { by: "caller", before: both(first, second) });
      await mint(`${a} + ${b}, during the probe`, { by: "caller", during: both(first, second) });
    }
  });
'''
marker = "  async function join(name: string"
assert text.count(marker) == 1
text = text.replace(marker, extra + "\n" + marker)
join_extra = '''    for (const [reason, mutate] of joinReasons) {
      await join(`${reason}, the caller joins`, { mutate, caller: true });
      await join(`${reason}, ended`, { mutate, state: "ended" });
      await join(`${reason}, ringing`, { mutate, state: "ringing" });
      await join(`${reason}, old room`, { mutate, rs: "RM_old" });
      await join(`${reason}, stale room`, { mutate, rooms: (w) => [{ name: w.id, sid: "RM_other", metadata: "room_other" }] });
      await join(`${reason}, stranger`, { mutate, identity: "cp_stranger" });
    }
'''
anchor = "    for (const [reason, mutate] of joinReasons) await join(reason, { mutate });\n"
assert text.count(anchor) == 1
text = text.replace(anchor, anchor + join_extra)
for copy in ("base", "head"):
    (HERE / copy / "src/zz-friend-record.test.ts").write_text(text)
    swap(HERE / copy / "src/pair-lock-harness.ts", "redisPrefix: this.suite.redisPrefix, media: this.media, push });",
         "redisPrefix: this.suite.redisPrefix, media: this.media, push, log: (line: string) => { (globalThis as any).zzLog?.push(line); } });")
print("ready")
