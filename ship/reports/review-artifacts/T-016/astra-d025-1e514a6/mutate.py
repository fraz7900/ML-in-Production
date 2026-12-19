from pathlib import Path
import shutil,os
p=Path(os.environ["P"])
for name,file,old,new in [
 ("noalert","calls/routes.ts","if (reservation.warn)","if (false)"),
 ("nolatch","rooms/media.ts","RETURNING NOT alerted AND","RETURNING true AND"),
 ("nostate","rooms/media.ts","AND state = 'sending'\"","\""),
 ("nononce","rooms/media.ts","nonce = $2 AND state = 'sending'\"","$2::text IS NOT NULL AND state = 'sending'\""),
 ("noread","rooms/media.ts","if (!live)","if (false)"),
 ("nolock","rooms/media.ts","SELECT pg_advisory_lock(","SELECT pg_advisory_xact_lock("),
 ("nooperator","backend.test.ts","AND pg_try_advisory_xact_lock(hashtextextended('room_send:' || call_id, 0))",""),
 ("noorder","rooms/media.ts","await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`, [callId]);",""),
]:
 d=p.parent/name
 shutil.copytree(p,d,ignore=shutil.ignore_patterns("node_modules"))
 f=d/"src"/file
 src=f.read_text()
 assert old in src
 src=src.replace(old,new,1)
 if name=="noorder":src=src.replace("if (!live)",old+"\n    if (!live)")
 f.write_text(src)
