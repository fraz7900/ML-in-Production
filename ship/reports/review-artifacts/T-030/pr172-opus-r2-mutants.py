import os
import subprocess

W = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus'
B = f'{W}/data/r2'
Y = f'{W}/projects/yaarian'


def mk(name, tar):
    d = f'{B}/{name}'
    os.makedirs(d, exist_ok=True)
    subprocess.run(['tar', '-xf', f'{B}/{tar}.tar', '-C', d, '--strip-components=2'], check=True)
    for link in ('node_modules', 'packages'):
        if not os.path.lexists(f'{d}/{link}'):
            os.symlink(f'{Y}/{link}', f'{d}/{link}')


def ed(v, f, pairs):
    p = f'{B}/{v}/services/backend/src/{f}'
    s = open(p).read()
    for a, b in pairs:
        assert s.count(a) == 1, (v, a, s.count(a))
        s = s.replace(a, b)
    open(p, 'w').write(s)


for v in ('head', 'verdictfirst', 'split', 'halfsplit', 'nostamp', 'presession', 'nofriendverdict', 'legacystamp'):
    mk(v, 'head')
mk('main', 'main')
mk('r1', 'r1')

p = f'{B}/verdictfirst/services/backend/src/delivery.ts'
s = open(p).read()
i = s.index('          if (mintOrdered) {\n')
j = s.index("          // The producer's verdict applies")
k = s.index('          // Lock waits and the relationship checks above')
open(p, 'w').write(s[:i] + s[j:k] + s[i:j] + s[k:])

CALL = 'const facts = await mintFacts(db, request.scope, services);\n'
ON = CALL + '''      const on = async (who: string) => !!(await one(db, "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [friendshipId, who]));
'''
ed('split', 'consent/v3.ts', [(CALL, ON + '      facts.mine = await on(account); facts.friend = await on(request.scope.friend);\n')])
ed('halfsplit', 'consent/v3.ts', [(CALL, ON + '      facts.friend = await on(request.scope.friend);\n')])
ed('nostamp', 'consent/notice.ts', [('!mutualAndLive(current) || !sameStamps(current, stamps)', '!mutualAndLive(current)')])
ed('presession', 'delivery.ts', [('mintOrdered = await v3!.prepare(client, session.accountId, mintFor);',
   'const early = await v3!.mint(client, session.accountId, mintFor); mintOrdered = async () => early;')])
# the legacy rise loses its value check
ed('nofriendverdict', 'consent/routes.ts', [('consentValue(currentState) !== consentValue(friendState) || ', '')])
# v3 write no longer moves write_stamp
ed('legacystamp', 'consent/ordering.ts', [('Number(wasEnabled !== enabled)]', '0 * Number(wasEnabled !== enabled)]')])
print('ok')
