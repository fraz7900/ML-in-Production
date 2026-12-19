// From projects/yaarian after build:shared, node --import tsx /path/to/astra-sdk.mjs
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
const root=pathToFileURL(process.cwd()+'/');
const req=createRequire(root);
const { AccessToken, TrackSource }=req('livekit-server-sdk');
const { roomTokenResponseSchema }=req('@yaarian/shared');
const { parsePrivate }=await import(new URL('scripts/e2e-client.ts',root));
const { inspectToken }=await import(new URL('scripts/e2e-token.ts',root));
const room='call_'+'r'.repeat(22),identity='cp_'+'p'.repeat(22),name='chaiowl';
const key='devkey',secret=randomBytes(32).toString('hex');
process.env.LIVEKIT_API_KEY=key;
for (const ttl of [60,61,600]) {
  const token=new AccessToken(key,secret,{identity,name,ttl});
  token.addGrant({room,roomJoin:true,canSubscribe:true,canPublish:true,canPublishSources:[TrackSource.MICROPHONE],canPublishData:false,canUpdateOwnMetadata:false});
  const jwt=await token.toJwt();
  const {exp,nbf}=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString());
  const access=parsePrivate(roomTokenResponseSchema({allowLocalDev:true}),{token:jwt,serverUrl:'ws://localhost:7880',expiresAt:new Date(exp*1000).toISOString()},'sdk');
  let accepted=false;
  try {accepted=inspectToken(access,room,name,[]).identity===identity;}
  catch(error){if(inspect(error).includes(jwt)) throw Error('JWT leaked');}
  const ok=accepted===(exp-nbf<=60);
  console.log(ok?'PASS':'FAIL','F-T-011-1','SDK signed lifetime',exp-nbf,'accepted',accepted);
  if(!ok) process.exitCode=1;
}
