"""Second set: run after patch.py. Standstills of the child and of Postgres' replies, late looks, more faults, FIX=1 repairs."""
from pathlib import Path

SRC = Path(__file__).resolve().parent / "m/services/backend/src"


def patch(name: str, pairs: list[tuple[str, str]]) -> None:
    text = (SRC / name).read_text()
    for old, new in pairs:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f"{name}: {count} matches for {old[:70]!r}")
        text = text.replace(old, new)
    (SRC / name).write_text(text)


zz = (SRC / "zz.ts").read_text()
(SRC / "zz.ts").write_text(zz + '''
export const streams = new Set<{ pause(): unknown; resume(): unknown; destroyed: boolean }>();
export const child: { now?: { kill(signal: "SIGSTOP" | "SIGCONT"): boolean } } = {};
// Postgres' replies stand still for the test process (and the server inside it); its own lock timers go on.
export const pausePg = (name: string) => {
  const wait = ms(name); if (!wait) return;
  const held = [...streams].filter((stream) => !stream.destroyed);
  note(`replies of ${held.length} connections stand still ${wait}`);
  held.forEach((stream) => stream.pause());
  setTimeout(() => held.forEach((stream) => stream.resume()), wait);
};
export const freeze = (name: string) => {
  const wait = ms(name); if (!wait || !child.now) return;
  const target = child.now; target.kill("SIGSTOP"); note(`child stands still ${wait}`);
  setTimeout(() => target.kill("SIGCONT"), wait);
};
''')

ZZ = 'import * as zz from "./zz.js";\n'
patch("app.ts", [
    ("  return new Pool({\n    connectionString,", "  const made = new Pool({\n    connectionString,"),
    ("    keepAliveInitialDelayMillis: 5_000,\n  });\n",
     "    keepAliveInitialDelayMillis: 5_000,\n  });\n"
     "  made.on(\"connect\", (client) => { zz.streams.add((client as unknown as { connection: { stream: never } }).connection.stream); });\n  return made;\n"),
    ('import { CLIENT_EXPIRY_MARGIN_MS,', ZZ + 'import { CLIENT_EXPIRY_MARGIN_MS,'),
])
patch("pr139-lock-wait.ts", [
    ("  letGo: number;\n", "  letGo: number;\n  sent: number;\n"),
    ("  await connection.query(\"COMMIT\");\n", "  const sent = Date.now();\n  await connection.query(\"COMMIT\");\n  zz.pausePg(\"pg\");\n"),
    ("began: asked - (waited ?? 0), letGo, gapMs };", "began: asked - (waited ?? 0), letGo, sent, gapMs };"),
    ("  const one = await holdWait(first, 2_600, going);\n",
     "  zz.freeze(\"freezeStart\");\n  const one = await holdWait(first, 2_600, going);\n  zz.freeze(\"freeze\");\n"),
])
patch("pr139-r2-repro.test.ts", [
    ("        let output = \"\";\n", "        zz.child.now = child;\n        let output = \"\";\n"),
    ('import { judgedRounds } from "./judged-rounds.js";\n', 'import { judgedRounds } from "./judged-rounds.js";\n' + ZZ),
])
patch("pr139-r3-repro.test.ts", [
    ("        const { child, done, output } = startExecutable(suite);\n        // As in",
     "        const { child, done, output } = startExecutable(suite);\n        zz.child.now = child;\n        // As in"),
    ('import { judgedRounds } from "./judged-rounds.js";\n', 'import { judgedRounds } from "./judged-rounds.js";\n' + ZZ),
])
patch("consent-v3-routes.test.ts", [
    ("expect(expiresAt()).toBeLessThan(held.letGo + 60_000);", "expect(expiresAt()).toBeLessThan((process.env.FIX ? held.sent + 1 : held.letGo) + 60_000);"),
    ("          late: heldMs >= 1_000 ?", "          late: (process.env.FIX && !held.seen ? held.gapMs >= 900 : heldMs >= 1_000) ?"),
])
patch("consent-era.test.ts", [
    ("            late: heldMs > budget - 500 || stoodMs > 500 ?",
     "            late: (process.env.FIX && !seen ? gapMs > 2_000 : heldMs > budget - 500) || stoodMs > 500 ?"),
    ("          const { seen, letGo } = await holdWait(", "          const { seen, letGo, gapMs } = await holdWait("),
])
patch("join-removal.test.ts", [
    ('import { judgedRounds, watchStandstill } from "./judged-rounds.js";\n', 'import { judgedRounds, watchStandstill } from "./judged-rounds.js";\n' + ZZ),
    ("      let seen = false;\n      while (!seen && !answered", "      let seen = false;\n      await zz.late(\"look\");\n      while (!seen && !answered"),
    ("      if (client === a) firstFreedAt = Date.now();\n", "      if (client === a) { firstFreedAt = Date.now(); zz.pausePg(\"pg\"); zz.stand(\"after\"); }\n"),
])
patch("rooms/routes.ts", [
    ('  app.post("/v1/calls/:callId/token", async (request, reply) => {\n',
     '  app.post("/v1/calls/:callId/token", async (request, reply) => {\n'
     '    if (fault("tokenLocks") || fault("tokenShort")) {\n'
     '      const client = await services.pool.connect();\n'
     '      try {\n'
     '        await client.query("BEGIN");\n'
     '        if (fault("tokenShort")) await client.query("SET LOCAL lock_timeout = 700");\n'
     '        await client.query("SELECT 1 FROM accounts WHERE id = (SELECT caller FROM calls WHERE id = $1) FOR SHARE", [(request.params as { callId: string }).callId]);\n'
     '      } catch { /* the reply stays the same */ } finally { await client.query("ROLLBACK"); client.release(); }\n'
     '    }\n'),
])
text = (SRC / "rooms/routes.ts").read_text()
(SRC / "rooms/routes.ts").write_text('import { fault } from "../zz.js";\n' + text)
print("patched")
