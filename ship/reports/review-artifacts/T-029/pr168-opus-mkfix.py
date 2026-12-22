"""Derive the proposed test: move the prior ring's real expiry inside the pause instead of rewriting clock SQL text."""
from pathlib import Path

S = Path(__file__).resolve().parent
s = (S / "services/head/src/pr159-d222-opus.test.ts").read_text()


def rep(a: str, b: str) -> None:
    global s
    assert s.count(a) == 1, (a, s.count(a))
    s = s.replace(a, b)


i, j = s.index("const CLOCK_READ"), s.index("describe.skipIf")
s = s[:i] + s[j:]
rep("// then advances the poster session's clock reads past ring_expires_at (no elapsed-time window).",
    "// then moves the prior ring's expiry into the past, in the locked row and in the row object the POST already read. Every\n"
    "// later clock (SQL or node) then sees it expired, whatever its SQL text, and no setup step races a deadline.")
rep("locked = false, paused = false, expired = false,", "locked = false, paused = false,")
rep("      const interlude = async () => {", "      let previous: { ring_expires_at: Date } | undefined;\n"
    "      const interlude = async (own: (sql: string, values: unknown[]) => Promise<{ rowCount: number }>) => {")
rep("        // Advance only the poster session's clock reads past ring_expires_at (cannot UPDATE the locked calls row here).\n        expired = true;\n",
    "        const at: Date = (await suite.pool.query(\"SELECT clock_timestamp() + interval '5 milliseconds' AS at\")).rows[0].at;\n"
    "        expect((await own(\"UPDATE calls SET ring_expires_at=$2 WHERE id=$1\", [call, at])).rowCount).toBe(1);\n"
    "        previous!.ring_expires_at = at;\n"
    "        await s.until(\"moved expiry passes\", async () => Date.now() > at.getTime() + 20 &&\n"
    "          (await suite.pool.query(\"SELECT clock_timestamp() > $1::timestamptz + interval '20 milliseconds' AS past\", [at])).rows[0].past, 5000);\n")
i = s.index("            if (/FROM calls WHERE state IN")
j = s.index("          },\n        });\n      });\n")
s = s[:i] + """            const send = () => Reflect.apply(target, self, args);
            if (/FROM calls WHERE state IN[^]*FOR UPDATE/i.test(sql)) {
              locked = true;
              return Promise.resolve(send()).then((result) => { previous = result.rows[0]; return result; });
            }
            // Anchor: calls/routes.ts decideRing CTE. Refactoring that SQL fails loudly via paused === false.
            if (!locked || paused || !sql.includes("WITH t AS MATERIALIZED")) return send();
            paused = true;
            const own = (text: string, values: unknown[]) => Reflect.apply(target, self, [text, values]);
            if (where === "before") return interlude(own).then(send);
            return Promise.resolve(send()).then(async (rows) => { await interlude(own); return rows; });
""" + s[j:]
D = "await new Promise((r) => setTimeout(r, 3100));"
for v in (S / "services").iterdir():
    (v / "src/pr168-opus-fix.test.ts").write_text(s)
d = s.replace("        previous!.ring_expires_at = at;\n", f"        previous!.ring_expires_at = at;\n        {D}\n").replace("      const reply = await", f"      {D}\n      const reply = await")
assert d.count(D) == 2
(S / "services/head/src/pr168-opus-fixdelay.test.ts").write_text(d)
