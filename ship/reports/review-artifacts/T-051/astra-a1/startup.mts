// From projects/yaarian run timeout 20 node --import tsx ../../data/astra-a1/startup.mts
import {spawnSync} from 'node:child_process';
const cwd = "services/backend";
const env = {PATH:process.env.PATH, DEPLOY_ENV:"staging", DATABASE_URL:"postgresql://127.0.0.1:1/example", REDIS_URL:"redis://127.0.0.1:1", CONSENT_ERA:"1",
LIVEKIT_API_KEY:"example", LIVEKIT_API_SECRET:"x".repeat(32), DISCOVERY_CURSOR_SECRET:"x".repeat(32),
LIVEKIT_URL:"wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED:"true", LIVEKIT_ROOM_SCOPE:"exclusive", PORT:"0"};
for (const args of [["-e","process.stderr.write('test')"],["--import","tsx","src/index.ts"],["--import","tsx","src/index.ts"]]){
  const r = spawnSync(process.execPath,args,{cwd,encoding:"utf8",timeout:4000,env});
  console.log(r.status,r.error,r.signal,JSON.stringify(r.stderr));
}
