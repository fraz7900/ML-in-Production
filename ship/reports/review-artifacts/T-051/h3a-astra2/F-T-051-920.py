"""Run in the worktree root. Only starts a new tmpfs try-out with local images.
Use --recorded to check the already recorded evidence without starting Docker.
"""
from pathlib import Path
import subprocess,sys
s=Path(__file__).resolve().parent
if '--recorded' not in sys.argv:
    subprocess.run(['flock','-w','7000','/tmp/yaarian-tests-a.lock','python3',s/'cleanup.py','away-full'],check=True)
report=(s/'away-full.txt').read_text()
assert 'exit 1' in report and 'stdout tail /dev/full' in report
assert 'settings [(' in report and "left ['', '', '']" not in report
assert "after printed command ['', '', '']" in report
project=report.splitlines()[1]
err=report.split('stderr ',1)[1].splitlines()[0]
assert project in err and 'down' in err and 'server-set-try-' in err, 'No actionable warning on writable stderr: '+err
