"""Derive the proposed fix for F-T-029-2581 (alt-*.test.ts) and the Rfacts variants, from the head copies.

The fix records every Date the poster's queries returned and moves, in place, those equal to the ring's original expiry.
"""
import shutil
from pathlib import Path

S = Path(__file__).resolve().parent
SV = S / "services"
R = "src/calls/routes.ts"
COLLECT = """.then((r) => {
              for (const row of r?.rows ?? []) for (const value of Object.values(row)) if (value instanceof Date) seen.push(value);
              return r;
            })"""


def sub(s: str, pairs: list[tuple[str, str]]) -> str:
    for a, b in pairs:
        assert s.count(a) == 1, (a, s.count(a))
        s = s.replace(a, b)
    return s


def move(pad: str) -> str:
    return (f"const held = seen.filter((value) => value.getTime() === original);\n{pad}expect(held.length).toBeGreaterThan(0);\n"
            f"{pad}for (const value of held) value.setTime(at.getTime());")


DECL = ("let previous: { ring_expires_at: Date } | undefined;", "const seen: Date[] = [];\n      let original = 0;")
d222 = sub((SV / "head/src/pr159-d222-opus.test.ts").read_text(), [
    DECL,
    ("expect(previous).toBeDefined();\n        previous!.ring_expires_at = at;", move("        ")),
    ("const send = () => Reflect.apply(target, self, args);", f"const send = () => Promise.resolve(Reflect.apply(target, self, args)){COLLECT};"),
    ("return Promise.resolve(send()).then((result) => { previous = result.rows[0]; return result; });", "return send();"),
    ("await suite.pool.query(\"UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1\", [call]);",
     "original = (await suite.pool.query(\"UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1 RETURNING ring_expires_at\", [call])).rows[0].ring_expires_at.getTime();"),
])
r2 = sub((SV / "head/src/pr159-r2-astra.test.ts").read_text(), [
    DECL,
    ("expect(previous).toBeDefined();\n              previous!.ring_expires_at = at;", move("              ")),
    ("const result = Reflect.apply(target, self, args);", f"const result = Promise.resolve(Reflect.apply(target, self, args)){COLLECT};"),
    ("return Promise.resolve(result).then((res) => { previous = res.rows[0]; return res; });", "return result;"),
    ("await suite.pool.query(\"UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1\",[call]);",
     "original = (await suite.pool.query(\"UPDATE calls SET ring_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1 RETURNING ring_expires_at\",[call])).rows[0].ring_expires_at.getTime();"),
])

for v in ("Rfactsok", "Rfactsbug"):  # ringEnd is already declared further down in the handler
    p = SV / v / R
    s = p.read_text()
    p.write_text(s.replace("generation, ringEnd }", "generation, ringEnd: prevEnd }").replace("ring_expires_at: ringEnd }", "ring_expires_at: prevEnd }"))
for d in SV.iterdir():
    (d / "src/alt-d222.test.ts").write_text(d222)
    (d / "src/alt-r2.test.ts").write_text(r2)
shutil.copy(SV / "head/src/alt-d222.test.ts", S / "pr168-opus-r2-fix-d222.test.ts")
shutil.copy(SV / "head/src/alt-r2.test.ts", S / "pr168-opus-r2-fix-r2-astra.test.ts")
