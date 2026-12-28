import { readFileSync } from 'node:fs';
const mode=process.env.FAULT;
const step='/safety/erase/profile-step.ts', end='/safety/erase/ended.ts', replace='/auth/replace.ts';
const changes={
  barred:[end,'${account}.closed_at,','${account}.barred_at, ${account}.closed_at,'],
  cancelledStep:[step,'${observedUseRankSql}',`\${observedUseRankSql.replace("r.status = 'accepted'","r.status IN ('accepted','cancelled')")}`],
  replayDrops:[step,'if (!await lockAccountForStatus(db, accountId)) return false;',`if (!await lockAccountForStatus(db, accountId)) return false;
    if ((await db.query("UPDATE accounts SET used='no' WHERE id=$1 AND profile_erased_at IS NOT NULL",[accountId])).rowCount) return false;`],
  clock:[end,"LEAST(line + interval '48 hours', statement_timestamp())","statement_timestamp()"],
  line:[end,"LEAST(line + interval '48 hours', statement_timestamp())","line + interval '48 hours'"],
  later:[end,'(LEAST(\n  ${account}.closed_at','(GREATEST(\n  ${account}.closed_at'],
  early:[end,"'672 hours'","'671 hours'"],
  reset:[step,'${observedUseRankSql}',"${observedUseRankSql.replace('a.profile_set','false')}"],
  replay:[step,"AND a.profile_erased_at IS NULL",""],
  lower:[step,"array_position(ARRAY['no', 'answered', 'reached'], a.used)","1"],
  key:[step,"if (!await lockAccountForStatus(db, accountId)) return false;",""],
  answer:[replace,"OR (a.used = 'answered' AND a.status <> 'closed')",""],
  cancel:[replace,"r.status = 'accepted'","r.status IN ('accepted','cancelled')"],
  check:['/src/db.ts','await db.query(await readFile(new URL(file, directory), "utf8"));',
  `let content=await readFile(new URL(file,directory),"utf8");
   if(file.startsWith("044")) {
      if(!content.includes("AND NOT practice_requests")) throw Error("missing check");
      content=content.replace("AND NOT practice_requests","");
      console.log("044 minus practice_requests",content);
   } await db.query(content);`],
  column:['/src/db.ts','await db.query(await readFile(new URL(file, directory), "utf8"));',
  `await db.query(await readFile(new URL(file,directory),"utf8"));
   if(file.startsWith("044")){await db.query("ALTER TABLE accounts ADD COLUMN astra_extra int");console.log("044 added astra_extra")}`]
};
export default {test:{testTimeout:20000,hookTimeout:30000},plugins:[{name:'astra',enforce:'pre',
  transform(source,id){
    let s=source;
    if(process.env.PROBE && id.endsWith('/safety/erase/profile-step.test.ts')){
      let extra=readFileSync('../../../../data/t052-s2b-a/'+process.env.PROBE+'.txt','utf8');
      s=s.slice(0,s.lastIndexOf('});'))+extra+'\n});\n';
    }
    const edit=changes[mode];
    if(edit && id.endsWith(edit[0])){
      if(s.split(edit[1]).length!==2)throw Error('not unique: '+edit[1]);
      s=s.replace(edit[1],()=>edit[2])+'\nconsole.log('+JSON.stringify("LOADED "+mode+" "+JSON.stringify(edit))+');\n';
    }
    if(s!==source)return {code:s,map:null};
  }
}]};

