"""Confine the delayed chat fault to the messages GET only."""
from pathlib import Path
src=Path(__file__).resolve().parent/"projects/yaarian/services/backend/src"
erase=src/"safety/erase"
text=(src/"chat.ts").read_text()
old="""      const friendship = await keyedActiveFriendship(db, id, me);
      await warmUp(db, friendship, await dbNow(db), deliver, services);"""
new="""      const late = await db.query(`SELECT 1 FROM friendships f JOIN accounts a
        ON a.id=CASE WHEN f.account_a=$2 THEN f.account_b ELSE f.account_a END
        WHERE f.id=$1 AND f.removed_at IS NULL AND a.closed_at <= now()-interval '48 hours'`,[id,me]);
      if(!late.rowCount){
"""+old+"\n      }"
assert old in text
(src/"chat-read.ts").write_text(text.replace(old,new,1))
mock='vi.mock("../../chat.js",()=>import("../../chat-read.js"));\n'
(erase/"read-s7-worlds.test.ts").write_text(mock+(erase/"s7-worlds.test.ts").read_text())

