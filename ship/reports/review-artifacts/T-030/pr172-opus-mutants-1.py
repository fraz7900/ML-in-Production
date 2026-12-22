B='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-172-review-opus/data/mut/'
def ed(v,f,pairs):
    p=f'{B}{v}/services/backend/src/{f}'; s=open(p).read()
    for a,b in pairs:
        assert s.count(a)==1,(v,a,s.count(a)); s=s.replace(a,b)
    open(p,'w').write(s)
mint='''          if (mintOrdered) {
            try {
              minted = await mintOrdered();
            } catch (error) {
              if (error instanceof HttpError && error.status < 500) return;
              throw error;
            }
          }
'''
ed('swap','delivery.ts',[(mint,''),('          let minted: AnyOffer | undefined;\n','          let minted: AnyOffer | undefined;\n'+mint)])
ed('m-early','delivery.ts',[('mintOrdered = await v3!.prepare(client, session.accountId, mintFor);','const early = await v3!.mint(client, session.accountId, mintFor); mintOrdered = async () => early;')])
ed('m-noverdict','delivery.ts',[('if (!verdict) return;','if (!verdict && mintFor === undefined) return;')])
seal='return sealOffer({ ...request, arrivedAt: Date.now() }, state, Number(facts.own_version), facts.generation);'
ed('m-gen','consent/v3.ts',[(seal,seal.replace('facts.generation','await ownGeneration(db, request.scope)'))])
facts='const facts = await mintFacts(db, request.scope, services);'
ed('m-own','consent/v3.ts',[(facts,'''const early = (await one<{ own_version: string }>(db, "SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]))!;
      const facts = { ...(await mintFacts(db, request.scope, services)), own_version: early.own_version };''')])
ed('m-split','consent/v3.ts',[(facts,'''const all = await mintFacts(db, request.scope, services);
      const on = async (who: string) => !!(await one(db, "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [friendshipId, who]));
      const facts = { ...all, mine: await on(account), friend: await on(request.scope.friend) };''')])
