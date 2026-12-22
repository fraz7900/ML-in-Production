"""Runs named DB test files one at a time and appends a short result per run to results.txt. Usage: run.py head|mutants"""
import os
import re
import subprocess
import sys
import time

B = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus/data/f1941'
S = 'consent-legacy-rise-stamps'
HEAD = [(v, f, None) for v, f in [
    ('head', 'consent-receipts'), ('head', 'consent-s5b-dispatch'), ('head', 'consent-v3-legacy-rise-probe'),
    ('head', 'consent-v3-dispatch-schedules'), ('head', 'consent-notice'), ('head', 'consent-v3-revoked-rise'),
    ('head', 'notice-warmup'), ('head', 'consent-v3-session-wait')]]
MUT = [
    ('noready', 'consent-receipts', '601'),
    ('stalegen', 'consent-s5b-dispatch', '2401'),
    ('splitgen', 'consent-s5b-dispatch', '2401'),
    ('splitgen', S, 'one statement'),
    ('splittoggle', S, 'one statement'),
    ('pushnostamp', S, 'push path'),
    ('onlya', S, 'yaarian.v3 (straddle|between)|reversed'),
    ('onlyb', S, 'yaarian.v3 (straddle|between)|reversed'),
    ('nostamp', S, 'yaarian.v[12] queued|yaarian.v3 straddle'),
    ('swapside', S, 'control|confirm in between'),
    ('verdictfirst', S, 'yaarian.v3 (straddle|between)'),
    ('verdictfirst', 'consent-v3-legacy-rise-probe', None),
    ('nolive', 'consent-receipts', None),
    ('nolive', 'consent-notice', None),
    ('parent', S, None),
]


def verdictfirst() -> None:
    """Copies head and moves the verdict before the mint in delivery.ts."""
    d = f'{B}/verdictfirst'
    os.makedirs(d, exist_ok=True)
    subprocess.run(['tar', '-xf', f'{B}/HEAD.tar', '-C', d, '--strip-components=2'], check=True)
    for link in ('node_modules', 'packages'):
        if not os.path.lexists(f'{d}/{link}'):
            os.symlink(os.readlink(f'{B}/head/{link}'), f'{d}/{link}')
    p = f'{d}/services/backend/src/delivery.ts'
    s = open(p).read()
    i = s.index('          if (mintOrdered) {\n')
    j = s.index("          // The producer's verdict applies")
    k = s.index('          // Lock waits and the relationship checks above')
    open(p, 'w').write(s[:i] + s[j:k] + s[i:j] + s[k:])


if sys.argv[1] == 'mutants':
    verdictfirst()
for v, f, t in (HEAD if sys.argv[1] == 'head' else MUT):
    t0 = time.time()
    cmd = ['npx', 'vitest', 'run', f'src/{f}.test.ts'] + (['-t', t] if t else [])
    r = subprocess.run(cmd, cwd=f'{B}/{v}/services/backend', env={**os.environ, 'YAARIAN_DB_TESTS': '1', 'NO_COLOR': '1'},
                       capture_output=True, text=True)
    out = re.sub(r'\x1b\[[0-9;]*m', '', r.stdout + r.stderr)
    keep = [x.strip()[:170] for x in out.splitlines() if re.match(r'\s+(×|Tests )|AssertionError|Error: |TypeError', x)]
    with open(f'{B}/results.txt', 'a') as h:
        h.write(f'## {v} {f} {t or ""} exit={r.returncode} {time.time() - t0:.0f}s\n' + '\n'.join(keep) + '\n')
