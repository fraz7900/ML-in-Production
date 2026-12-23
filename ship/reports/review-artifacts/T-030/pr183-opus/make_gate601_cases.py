"""F-T-030-2021 reproduction. Usage: make_gate601_cases.py <consent-receipts.test.ts> <dst>.

Writes three variants of case 601 (10 runs each):
  asis   the case of PR #183, unchanged
  slow   the same, with 50 ms between "gate entered" and closing the socket. If the gate held the dispatcher, the delay would change
         nothing; it holds the notice job, so the rise is sent first and the case goes red on correct production code.
  fixed  as slow, but the gate only takes a readNotice whose transaction has locked a session row (the dispatcher).
"""
import sys

with open(sys.argv[1]) as handle:
    text = handle.read()

GATE = text[text.index("  function gateNoticeRead("):text.index('  it("601 closing')]
START = text.index('  it("601 closing')
CASE = text[START:text.index("  it.each([", START)]


def once(source, old, new):
    assert source.count(old) == 1, (old, source.count(old))
    return source.replace(old, new)


def variant(name, gate, delay_ms):
    case = once(CASE, '  it("601 closing', f'  it.each(Array.from({{ length: 10 }}, (_, i) => i))("{name} %i: 601 closing')
    case = once(case, "gateNoticeRead(id)", f"{gate}(id)")
    if delay_ms:
        case = once(case, "      await gate.entered;\n", f"      await gate.entered;\n      await delay({delay_ms});\n")
    return case


FIXED = once(GATE, "function gateNoticeRead(", "function gateDispatcherRead(")
FIXED = once(FIXED, "    let consumed = false;\n", "    let consumed = false;\n    const dispatchers = new WeakSet<object>();\n")
FIXED = once(FIXED, "      if (consumed || ",
             '      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) dispatchers.add(db as object);\n'
             "      if (consumed || !dispatchers.has(db as object) || ")

cases = FIXED + variant("asis", "gateNoticeRead", 0) + variant("slow", "gateNoticeRead", 50) + variant("fixed", "gateDispatcherRead", 50)
with open(sys.argv[2], "w") as handle:
    handle.write(text[:START] + cases + text[START:])
