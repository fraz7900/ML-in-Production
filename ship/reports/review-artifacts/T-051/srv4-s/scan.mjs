import {execFileSync} from "node:child_process";
import {stripTypeScriptTypes} from "node:module";
import {readdirSync,readFileSync} from "node:fs";
import assert from "node:assert/strict";
const root = "projects/yaarian/services/backend/src/";
const base = "b7ad045f8461a63cf2d5a1bc76cc241a73854a31";
const head = "118a42a4193a3aeaa2e86473b58448aff9ef91bf";
const get=(rev,file)=>execFileSync("git",["show",rev+":"+root+file],{encoding:"utf8"});
const read=async rev=>import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(get(rev,"lock-sites.ts"))).toString("base64"));
const [a,b]=await Promise.all([read(base),read(head)]);
const sources=new Map();
for(const file of readdirSync(root,{recursive:true,encoding:"utf8"})){
  if(!file.endsWith(".ts")||/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(file))continue;
  sources.set(file,readFileSync(root+file,"utf8"));
}
for(const rev of [base,head]){
  sources.set("app.ts",get(rev,"app.ts"));
  const sites = scan=>[...sources].flatMap(([f,s])=>scan.scanSource(f,s));
  assert.deepEqual(sites(a),sites(b));
  for(const scan of [a,b])assert.deepEqual(scan.s0Violations(sources),[]);
  console.log(rev,sources.size,"sources",sites(a).length,"lock sites, no violations in either scan");
}
const ro=["safety/erase/ended.ts","safety/erase/main.ts","staff/read.ts"];
const files=[...ro,"staff/decide.ts","auth/delete-account.ts","staff/codes.ts","auth/invitations.ts","auth/replace.ts","auth/small-clean.ts","calls/routes.ts"];
const sqls=[
  'SELECT 1', 'SELECT 1 FROM invitations','SELECT 1 FROM account_erasures','SELECT 1 FROM "public"."invitations"',
  'INSERT INTO account_erasures VALUES ($1)','iNsErT INTO public."account_erasures" VALUES ($1)',
  'insert into account_erasures default values','WITH x AS (INSERT INTO account_erasures DEFAULT VALUES RETURNING *) SELECT * FROM x',
  'INSERT /* ; */ INTO account_erasures VALUES ($1)', 'INSERT INTO -- ok\naccount_erasures VALUES ($1)',
  'INSERT INTO account_\\\nerasures VALUES ($1)', 'INSERT INTO account_erasures VALUES ($1) ON CONFLICT DO UPDATE SET x=1',
  'UPDATE account_erasures SET x=1','DELETE FROM account_erasures','MERGE INTO account_erasures USING x ON true WHEN MATCHED THEN DELETE',
  'TRUNCATE account_erasures', 'SELECT 1 FROM account_erasures FOR UPDATE SKIP LOCKED',
  'UPDATE account_erasures SET x=1 FOR UPDATE /* ok */ SKIP LOCKED',
  'UPDATE account_erasures SET x=1 /* FOR UPDATE SKIP LOCKED */',
  'UPDATE accounts SET bio=$2 WHERE NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id=$1)',
  'SELECT 1 FROM account_erasures; DELETE FROM account_erasures; SELECT * FROM invitations',
  'SELECT 1 /* invitations */', 'SELECT 1 -- account_erasures', 'SELECT 1 FROM account_erasures /* INSERT */',
  "SELECT '--'; DELETE FROM account_erasures", "SELECT '/*'; DELETE FROM invitations; SELECT '*/'",
  'SELECT 1 FROM account_erasures /* no UPDATE */', 'SELECT 1 /* DELETE FROM account_erasures */',
];
let cases=0,adds=0,notes=0,kept=0;
for(const file of files)for(const sql of sqls)for(const prefix of ["","/* table */ ","-- comment\n","-- comment\\n"])for(const claim of ["","claimInvitation(db);\n"]){
  const code=claim+"await db.query("+String.fromCharCode(96)+prefix+sql+String.fromCharCode(96)+");";
  const scan=mod=>mod.s0Violations(new Map([[file,code]])).filter(x=>x.file===file);
  const old=scan(a),current=scan(b);
  const plain=current.map(({note,...rest})=>rest);
  assert.equal(plain.length,new Set(plain.map(x=>JSON.stringify(x))).size,code);
  assert.deepEqual(plain.filter(x=>old.some(y=>y.rule===x.rule)),old,code);
  for(const hit of current){
    if(hit.note){assert.match(hit.note,/\/\//);notes++}
    if(!old.some(o=>o.rule===hit.rule)){
      assert(ro.includes(file)&&/INSERT/i.test(sql)&&hit.rule.includes("account_erasures"),code);
      adds++;
    }
  }
  if(ro.includes(file)&&/^(insert|WITH)/i.test(sql))assert(current.some(x=>x.rule.includes("account_erasures")),code);
  if(!claim&&sql==="SELECT 1 /* invitations */"&&file!=="auth/invitations.ts")assert(current.some(x=>x.note));
  if(claim&&!["auth/replace.ts","auth/invitations.ts"].includes(file))assert(current.some(x=>x.rule.includes("invitations")&&!x.note));
  kept+=old.length;cases++;
}
console.log({cases,kept,adds,notes},"no duplicate, lost or reordered messages");
