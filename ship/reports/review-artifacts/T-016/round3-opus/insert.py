"""Insert the round-3 probes into a scratch copy of backend.test.ts (argv: test file, include file)."""
import sys

test_path, inc_path = sys.argv[1], sys.argv[2]
with open(test_path, encoding="utf8") as handle:
    source = handle.read()
with open(inc_path, encoding="utf8") as handle:
    probes = handle.read()
anchor = '  it("F-T-016-12:'
if anchor not in source:
    anchor = '  it("F-T-016-1: keeps the records'
assert source.count(anchor) == 1, "anchor not unique"
with open(test_path, "w", encoding="utf8") as handle:
    handle.write(source.replace(anchor, probes + anchor, 1))
print("inserted before", anchor.strip())
