import {readFile} from 'node:fs/promises'
import {readConfig,startWarnings} from '../../projects/yaarian/services/backend/src/config.ts'
import {createReadyPool} from '../../projects/yaarian/services/backend/src/ready.ts'
const source=await readFile(new URL('../../projects/yaarian/services/backend/README.md',import.meta.url),'utf8')
const settings=Object.fromEntries(source.split('```env\n')[1].split('```')[0].trim().split('\n').map(line=>line.replace(/<[^>]+>/g,'x'.repeat(32)).split('=')))
for(const extra of [{},{FRIEND_CALLS_ENABLED:'true'},{INVITATION_REQUIRED:'false'},{PORT:'0'}, {LIVEKIT_WEBHOOK_PORT:'3000'},{MIN_CLIENT_VERSION:undefined},{DB_MAX_CONNECTIONS:'32'}]){
 try{
 const c=readConfig({...settings,...extra})
 const p=createReadyPool(c.DATABASE_URL)
 console.log(extra, 'accepted',startWarnings(c),'minimum free', c.DB_MAX_CONNECTIONS-c.DB_FOREGROUND_POOL_SIZE-c.DB_MAINTENANCE_POOL_SIZE-c.DB_DELIVERY_POOL_SIZE-c.DB_PRE_AUTH_POOL_SIZE-p.options.max)
 await p.end()
 }catch{ console.log(extra,'refused') }
}
