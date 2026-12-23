import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const probe = process.env.PROBE;
const mode = probe === 'drop-before' ? 'drop' : probe === 'extra-base' ? 'extra' : probe === 'warm-fail' ? 'warm' : probe==='ttl-fail' ? 'ttl' : probe;
const base = file => execFileSync('git', ['show','b37e3d01:projects/yaarian/services/backend/src/'+file],{encoding:'utf8'});
const section = (s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1); if(i<0 || j<i)throw Error(a);return s.slice(i,j)};
const overlay = (s, file) => {
  if(mode==='early')return base(file);
  if(mode==='split') {
    const old=base(file);
    return s.replace(section(s,'      const facts = await mintFacts','    };'),section(old,'      const owner = (await one','    },')
      .replace('sealOffer(db, request, await ownState(db, services, request), Number(owner.own_version))','sealOffer(request, await ownState(db, services, request), Number(owner.own_version), await ownGeneration(db, request.scope))'));
  }
  if(mode==='late') {
    const mint=section(s,'          if (mintOrdered)',"          // The producer");
    return s.replace(mint,'').replace('          // Lock waits and the relationship',mint+'          // Lock waits and the relationship');
  }
  if(mode==='toggles') return s.replace('facts.mine && facts.friend','facts.mine && (await bothToggles(db, request.scope)).friend');
  if(mode==='warm') return s.replace(',\n      ${warmedSql("$1", 4)} AS warmed','').replace('friend, ...warmupArgs(config.warmup)','friend').replace('warmedUp: facts.warmed','warmedUp: await warmedUpNow(db, request.scope.friendshipId, services)');
  if(mode==='ttl')return s.replace('{ ...request, arrivedAt: Date.now() }','request');
  if(mode==='keys')return s.replace('mintOrdered = await v3!.prepare(client, session.accountId, mintFor);','mintOrdered = () => v3!.mint(client, session.accountId, mintFor);');
  if(mode==='drop') return s.replace('minted = await mintOrdered();','minted = await mintOrdered(); if (minted.mine && !minted.mutual) return;');
  if(mode==='extra')return s.replace('  it("negotiates',readFileSync('../../../../data/extra.ts','utf8')+'\n  it("negotiates');
  if(mode==='warmtest')return s.replace('  it("A: a mint',readFileSync('../../../../data/warm.ts','utf8')+'\n  it("A: a mint');
  throw Error(mode);
};
const file=['early','late','keys','drop'].includes(mode)?'delivery.ts':mode==='extra'?'consent-v3-delivery.test.ts':mode==='warmtest'?'consent-v3-mint-facts.test.ts':'consent/v3.ts';
export default {plugins:[{name:'pr172-check',enforce:'pre',load(id){
  if(probe==='drop-before' && id.endsWith('/backend/src/consent-v3-delivery.test.ts'))return base('consent-v3-delivery.test.ts');
  if(probe==='extra-base') for(const src of ['delivery.ts','consent/v3.ts']) if(id.endsWith('/backend/src/'+src))return base(src);
  if(probe.endsWith('-fail') && id.endsWith('/backend/src/consent-v3-mint-facts.test.ts'))return readFileSync(id,'utf8').replace('  it("A: a mint',readFileSync('../../../../data/warm.ts','utf8')+'\n  it("A: a mint');
  if(!id.endsWith('/backend/src/'+file))return;
  const s=readFileSync(id,'utf8'), out=overlay(s,file);
  if(s===out)throw Error('mutation not applied');
  console.log('applied',probe,file);
  return out;
}}]};
