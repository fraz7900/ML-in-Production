from pathlib import Path
import json,os,subprocess
d=Path(__file__).resolve().parent
mobile=d.parents[1]/'projects/yaarian/apps/mobile'
os.chdir(mobile)
r,p,s='sdkMediaRoom','sdkPublication','liveKitStats'
tests=['__tests__/'+t+'.test.ts' for t in ('astraOwnership','astraCoverage','pr194AstraR1','liveKitStats','sdkMediaRoom','sdkMediaRoomPublish','pr194OpusR1Repro')]
cases=[
('control',r,'',''),
('want',p,'wantMuted || isClosed()','isClosed()'),
('closed',p,'wantMuted || isClosed()','wantMuted'),
('alwaysBlock',p,'return rawUnmute();','return local;'),
('ended',p,'"ended", ',''),
('resumed',p,', "upstreamResumed"',''),
('published',p,'room.on(PUBLISHED_EVENT, notify);',''),
('ambiguous',s,'only([...new Set(named)])','named[0]'),
('unknown',s,'!DIRECT_LOCAL_CANDIDATE_TYPES.has(local["candidateType"])','typeof local["candidateType"] !== "string" || local["candidateType"] === "relay"'),
('noPrflx',s,', "prflx"',''),
('noClaim',r,'claimedTracks.add(raw);',''),
('stopOwner',r,'if (claimedTracks.has(raw)) {','if (claimedTracks.has(raw)) { safeStop(track);'),
('lateClaim',r,'claimedTracks.add(raw);','',),
('listen',r,'engine.on(UNPUBLISHED_EVENT, onEngineUnpublished);',''),
('unlisten',r,'engine.off(UNPUBLISHED_EVENT, onEngineUnpublished);',''),
('revokeImmediate',r,'revoked = true;\n      safeStop(track);\n      abandon();','revoked = true;'),
('timeout',r,'8_000','11_000'),
('lateCleanup',r,'if (!timerFired) return;','return;'),
('cancel',r,'cancelTimer();',''),
('membership',r,' || !isLocalTrackPublished(room, local)',''),
('current',r,'current !== local || ',''),
('statsClosed',r,'if (closed || current !== local','if (current !== local'),
('statsAll',r,'if (closed || current !== local || !isLocalTrackPublished(room, local)) return null;',''),
('serverClear',r,'if (current === local) current = null;',''),
]
for name,f,old,new in cases:
 src=(mobile/'src/calls'/f'{f}.ts').read_text()
 assert old in src
 src=src.replace(old,new,1)
 if name=='lateClaim': src=src.replace('current = local;', 'claimedTracks.add(raw); current = local;')
 src=src.replace('from "..', 'from "'+str(mobile/'src')).replace('from "./','from "'+str(mobile/'src/calls')+'/')
 dest=d/(name+'.ts')
 with dest.open('x') as out: out.write(src)
 mapper={'/'+f+'$':str(dest)}
 with (d/(name+'.log')).open('x') as log:
  res=subprocess.run(['../../node_modules/.bin/jest','--runInBand','--moduleNameMapper',json.dumps(mapper),'--runTestsByPath',*tests],stdout=log,stderr=subprocess.STDOUT)
 print(name,res.returncode,[line for line in (d/(name+'.log')).read_text().splitlines() if line.startswith('Tests:')],flush=True)
 if name=='control' and res.returncode:break
