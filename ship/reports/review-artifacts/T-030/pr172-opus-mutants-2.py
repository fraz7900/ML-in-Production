B='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus/data/mut/'
def ed(v,f,pairs):
    p=f'{B}{v}/services/backend/src/{f}'; s=open(p).read()
    for a,b in pairs:
        assert s.count(a)==1,(v,a,s.count(a)); s=s.replace(a,b)
    open(p,'w').write(s)
ed('m-leak','consent/v3.ts',[('mutual: facts.mine && facts.friend','mutual: facts.friend')])
ed('m-lock','consent/v3.ts',[('''    FROM consent_owners WHERE friendship_id = $1 AND account_id = $2
  `, [friendshipId, account, friend, ...''','''    FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR SHARE
  `, [friendshipId, account, friend, ...''')])
# session row before the era row and pair keys
ed('m-order','delivery.ts',[('          if (mintFor !== undefined) {\n','          if (mintFor !== undefined) {\n            await one(client, "SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE", [session.tokenHash]);\n')])
# main with the original F-T-030-1301 defect put back: two separate toggle reads
ed('main-split','consent/v3.ts',[('const { mine, friend } = await bothToggles(db, scope);','''const on = async (who: string) => !!(await one(db, "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [scope.friendshipId, who]));
  const mine = await on(scope.account); const friend = await on(scope.friend);''')])
ed('p-1301','consent-v3-delivery.test.ts',[('await until(() => paused || a.consent().length > 0);','await until(() => paused || a.consent().length > 0); expect(paused).toBe(true);')])
