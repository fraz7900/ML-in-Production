import os
import shutil
import subprocess

W = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus'
B = f'{W}/data/f1941'
Y = f'{W}/projects/yaarian'


def mk(n, rev='HEAD'):
    d = f'{B}/{n}'
    os.makedirs(d, exist_ok=True)
    t = f'{B}/{rev}.tar'
    if not os.path.exists(t):
        subprocess.run(['git', 'archive', '-o', t, rev, 'projects/yaarian/services', 'projects/yaarian/tsconfig.base.json',
                        'projects/yaarian/package.json'], cwd=W, check=True)
    subprocess.run(['tar', '-xf', t, '-C', d, '--strip-components=2'], check=True)
    for l in ('node_modules', 'packages'):
        if not os.path.lexists(f'{d}/{l}'):
            os.symlink(f'{Y}/{l}', f'{d}/{l}')


def ed(v, f, *pairs):
    p = f'{B}/{v}/services/backend/src/{f}'
    s = open(p).read()
    for a, b in pairs:
        assert s.count(a) == 1, (v, a, s.count(a))
        s = s.replace(a, b)
    open(p, 'w').write(s)


N, R, D = 'consent/notice.ts', 'consent/routes.ts', 'delivery.ts'
READ = '    const current = await readNotice(fresh, row.id);\n'
BOTH = 'row.stamp_a === stamps.a && row.stamp_b === stamps.b;'
M = {
    'nostamp': (N, ('!mutualAndLive(current) || !sameStamps(current, stamps)', '!mutualAndLive(current)')),
    'onlya': (N, (BOTH, 'row.stamp_a === stamps.a;')),
    'onlyb': (N, (BOTH, 'row.stamp_b === stamps.b;')),
    'pushnostamp': (R, ('true, config.warmup, stamps)', 'true, config.warmup)')),
    'noready': (D, ('          if (socket.readyState !== socket.OPEN) return;\n          if (socket.bufferedAmount',
                    '          if (socket.bufferedAmount')),
    'stalegen': (N, ('offerFor(current, recipient,', 'offerFor(row as FriendRow, recipient,')),
    'splitgen': (N, (READ, '    const early = (await one<FriendRow>(fresh, "SELECT * FROM friendships WHERE id = $1", [row.id]))!;\n' + READ),
                 ('offerFor(current, recipient,', 'offerFor(early, recipient,')),
    'splittoggle': (N, (READ, READ + '''    if (current) {
      const { rows } = await fresh.query<{ account_id: string }>("SELECT account_id FROM consents WHERE friendship_id = $1", [row.id]);
      current.on_a = rows.some((r) => r.account_id === row.account_a); current.on_b = rows.some((r) => r.account_id === row.account_b);
    }
''')),
    'swapside': (R, ('noticeAuthorize(friendship, theirs, stamps)', 'noticeAuthorize(friendship, mine, stamps)')),
    'nolive': (N, ('!current || !mutualAndLive(current) || !sameStamps', '!current || !sameStamps')),
}
for v, (f, *p) in M.items():
    mk(v)
    ed(v, f, *p)
mk('head')
mk('parent', 'c455704')
shutil.copy(f'{Y}/services/backend/src/consent-legacy-rise-stamps.test.ts', f'{B}/parent/services/backend/src/')
for v in ('head', 'parent'):
    shutil.copy(f'{B}/lost.test.ts', f'{B}/{v}/services/backend/src/f1941-lost.test.ts')
print('ok')
