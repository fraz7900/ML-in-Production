import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
import {closeForPerson} from '../../projects/yaarian/services/backend/src/staff/codes.ts'
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
const config=readConfig()
const url=new URL(config.DATABASE_URL)
if(url.hostname!=='127.0.0.1'||url.pathname!=='/yaarian_k3c1s_test')throw Error('wrong database')
const pool=createAppPool(config.DATABASE_URL,2)
process.on('message',async id=>{
 if(id==='finish'){await pool.end();process.disconnect();return}
 const result=await closeForPerson({config,pool,delivery:new Delivery(undefined),rooms:{deleteRoom:async()=>{}}},'s62',id)
 process.send(result.answer)
})
process.send('ready')
