"""Reviewer O, round 3: two older reproductions with an adapted set-up; what they assert about the app stays as it was.

replacement: its waiting request was older than the friendship that was removed. The server allows one waiting request for a pair and none
between friends, so such a row cannot exist; it now gets a time after the friendship.
366: it checked that the friends list was the very last call; the requests are now read after it. It now checks that the list was read
again after the success, which is what that line was there for.
"""
from pathlib import Path

SCRATCH = Path(__file__).resolve().parent
TESTS = SCRATCH / "head2/apps/mobile/__tests__"


def adapt(source, target, before, after):
    text = (TESTS / source).read_text()
    if text.count(before) != 1:
        raise SystemExit(f"found {text.count(before)} times: {before}")
    (TESTS / target).write_text(text.replace(before, after))


adapt("r2AstraExtra.test.ts", "r2AstraExtraAdapted.test.ts",
      '{...pending,id:"freq_GGGGGGGGGGGGGGGGGGGGGG"}',
      '{...pending,id:"freq_GGGGGGGGGGGGGGGGGGGGGG",createdAt:"2026-12-04T00:00:00.000Z"}')
phone = (TESTS / "r1AstraPhone.test.ts").read_text()
first, second = "    q.data(FRIENDS,{items:[]});\n    reply.resolve(empty());\n", "    expect(q.sent.at(-1)).toBe(FRIENDS);\n"
assert phone.count(first) == 1 and phone.count(second) == 1
phone = phone.replace(first, "    q.data(FRIENDS,{items:[]});\n    const beforeSuccess = q.sent.length;\n    reply.resolve(empty());\n")
phone = phone.replace(second, "    expect(q.sent.slice(beforeSuccess)).toContain(FRIENDS);\n")
(TESTS / "r1AstraPhoneAdapted.test.ts").write_text(phone)
print("adapted")
