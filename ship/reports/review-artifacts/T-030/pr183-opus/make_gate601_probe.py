"""PR #183 review: which readNotice caller does the re-pointed 601 gate park? Usage: make_gate601_probe.py <src> <dst>.

Repeats case 601 and records, for each parked call, whether its transaction had locked a session row (the dispatcher) or not
(the notice job). Prints one line per run to GATE_OUT.
"""
import sys

with open(sys.argv[1]) as handle:
    text = handle.read()


def swap(old, new):
    global text
    assert text.count(old) == 1, (old, text.count(old))
    text = text.replace(old, new)


swap('    const original = database.one;\n    let consumed = false;\n',
     '    const original = database.one;\n    let consumed = false;\n    const dispatchers = new WeakSet<object>();\n')
swap('      if (consumed || !sql.includes("n.announced_a::text")',
     '      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) dispatchers.add(db as object);\n'
     '      if (consumed || !sql.includes("n.announced_a::text")')
swap('      consumed = true;\n      entered.resolve();\n      await release.promise;\n'
     '      try { return await original(db, sql, args); } finally { finished.resolve(); }\n    });\n'
     '    return { entered: entered.promise, release: release.resolve, finished: finished.promise };\n  }\n\n  it("601 closing',
     '      consumed = true;\n      appendFileSync(process.env.GATE_OUT!, dispatchers.has(db as object) ? "dispatcher\\n" : "notice job\\n");\n'
     '      entered.resolve();\n      await release.promise;\n'
     '      try { return await original(db, sql, args); } finally { finished.resolve(); }\n    });\n'
     '    return { entered: entered.promise, release: release.resolve, finished: finished.promise };\n  }\n\n'
     '  it.each(Array.from({ length: 20 }, (_, i) => i))("run %i 601 closing')
text = 'import { appendFileSync } from "node:fs";\n' + text
with open(sys.argv[2], "w") as handle:
    handle.write(text)
