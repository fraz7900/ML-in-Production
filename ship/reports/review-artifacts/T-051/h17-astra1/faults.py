"""Run inside projects/yaarian under slot B. Change only scratch copies."""
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parent
script = Path("infra/server/yaarian.sh").resolve()
source = script.read_text()
table = Path("scripts/server-command.test.ts").read_text().replace("../../../data/h6/", "./")
faults = [
    ('mark() { tag "$1" "started-${1:7:12}"; }',
     'mark() { dk tag "$1" "$project:started-${1:7:12}" >/dev/null || true; }', 'a mark that Docker refuses'),
    ('[[ $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped',
     '[[ $1 == failed || $c_state != @(running|restarting|paused) ]] || fail "${1}_server_not_stopped',
     'a failed new server that still runs'),
    ('ask_name "$c_image" || unknown=1', 'ask_name "$c_image" || true', 'ends with 1 where the running server'),
    ('  [[ $c_state == @(running|restarting|paused) ]] || lock=',
     '  [[ $command == status || $c_state == @(running|restarting|paused) ]] || lock=', 'waits for the statement'),
    ('[[ $image == "$1" ]] || x=$(called "$image"); ', '', 'a started image that cannot be read'),
    (', ...s.marked]', ']', 'the judge counts a mark'),
]

def check(rows, pattern, failure):
    fixture = root/"rows.mts"
    fixture.write_text(rows)
    run = subprocess.run(["node", "--test", "--test-isolation=none", "--test-reporter=tap", "--test-name-pattern", pattern,
                          str(fixture)], text=True, capture_output=True)
    results = [s.strip() for s in run.stdout.splitlines() if pattern in s and "ok " in s]
    print(run.returncode, results, flush=True)
    if not results:
        print(run.stderr[:500], run.stdout[-600:])
    assert results and run.returncode == int(failure)
    assert any(s.startswith("not ok") for s in results) == failure

for index, (old, new, pattern) in enumerate(faults, 1):
    print("case", index, flush=True)
    check(table.replace("../infra/server/yaarian.sh", script.as_uri()), pattern, False)
    if index == 6:
        assert table.count(old) == 1
        check(table.replace(old, new).replace("../infra/server/yaarian.sh", script.as_uri()), pattern, True)
    else:
        assert source.count(old) == 1
        target = root/"changed.sh"
        target.write_text(source.replace(old,new))
        check(table.replace("../infra/server/yaarian.sh", target.as_uri()), pattern, True)
        target.write_text(source)

head = table.split('describe("yaarian.sh"')[0].replace("../infra/server/yaarian.sh",script.as_uri())
helper = table[table.index("  const removeByHand"):table.index("  for (const [title, setup, wrong")]
fixture = root/"checks.mts"
fixture.write_text(head + helper + (root/"checks.ts").read_text())
subprocess.run(["node",str(fixture)], check=True)
