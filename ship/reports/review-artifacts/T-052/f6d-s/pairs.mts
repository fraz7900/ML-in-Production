import {db} from './base.mts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import {eraseChatStep} from '../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts'
import {runEraseCommand} from '../../projects/yaarian/services/backend/src/safety/erase/main.ts'
const p=await db('spairs')
const q=async sql=>(await p.query(sql)).rows
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,9)n;
 UPDATE accounts SET status='closed',closed_at=now()-interval '51h',line_id=gen_random_uuid() WHERE id='2';
 UPDATE accounts SET line_id=(SELECT line_id FROM accounts WHERE id='2') WHERE id='3';
 UPDATE accounts SET status='suspended', suspended_until=now()-interval '4h' WHERE id IN ('5','6');
 UPDATE accounts SET suspended_until=null,status='active' WHERE id='6';
 UPDATE accounts SET status='banned' WHERE id='7';
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f'||n,'1',n::text,now()-interval '90h',CASE WHEN n=8 THEN now()-interval '30h' WHEN n=9 THEN now()-interval '49h' END FROM generate_series(2,9)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES('old','1','4',now()-interval '150h',now()-interval '99h');
 INSERT INTO messages SELECT id,id,'1','test',now() FROM friendships;
 INSERT INTO messages SELECT 'bulk'||n,'old','4','x',now() FROM generate_series(1,1600)n;
 UPDATE erase_line SET line=now()-interval '25h'`)
for(const command of ['dry-run','check'])await runEraseCommand(p,[command])
const make=()=>createEraseLoop({pool:p,mode:'chats',warn:console.log,pause:async()=>{}})
await Promise.all([make().tick(),make().tick()])
console.log(await q("SELECT id,chat_erased_at IS NOT NULL AS stamped,(SELECT count(*) FROM messages WHERE friendship_id=f.id) AS messages FROM friendships f ORDER BY id"))
for(const command of ['dry-run','check'])await runEraseCommand(p,[command])
console.log('30h actual',await eraseChatStep(p,'f8'))
await q("DELETE FROM erase_line")
for(const args of [['check'],['go-on'],['go-on','--yes'],['dry-run']])console.log(args,await runEraseCommand(p,args))
await p.end()
