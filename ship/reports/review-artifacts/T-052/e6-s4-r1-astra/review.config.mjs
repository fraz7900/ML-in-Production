import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const mode=process.env.S4_MODE ?? "review"
const dir="../../../../data/t052-s4-a/"
function change(code,from,to){
  if(!code.includes(from)) throw Error("missing change point "+from)
  return code.replace(from,()=>to)
}
const variants={
  barredAgain:["ended","(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),","(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a), (SELECT barred_at FROM accounts WHERE id = ${friendship}.account_b), (SELECT barred_at FROM accounts WHERE id = ${friendship}.account_a),"],
  earlyCommit:["consent-step","let changed = 0;", "let changed = 0; await db.query(\u0060DELETE FROM consents WHERE friendship_id = $1 AND ${due}\u0060,[friendshipId]); await db.query('COMMIT'); await db.query('BEGIN'); await db.query('SET LOCAL lock_timeout = 250');"],
  clockOnly:["ended","< ${eraseLineSql} AND ${ended} ","IS NOT NULL AND ${ended} "],
  lineOnly:["ended"," AND ${ended} <= statement_timestamp() - interval '48 hours'",""],
  barred:["ended","    ${friendship}.removed_at,","    ${friendship}.removed_at, (SELECT barred_at FROM accounts WHERE id = ${friendship}.account_b), (SELECT barred_at FROM accounts WHERE id = ${friendship}.account_a),"],
  writers:["consent-step"," of BATCHES)"," of [...BATCHES].reverse())"],
  noKey:["consent-step",'await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");',''],
  noStamp:["consent-step",'...consentEraseList.zeroed.map((column) => `${column} = 0`)','...consentEraseList.zeroed.slice(1).map((column) => `${column} = 0`)'],
  noWarm:["consent-step",'columnsLeftSql(friendship),','columnsLeftSql(friendship).replace(friendship + ".warmed_up_at IS NOT NULL", "FALSE"),'],
  split:["consent-step","      changed +=", '      if (table === "pair_notice") { await db.query("COMMIT"); await db.query("BEGIN"); await db.query("SET LOCAL lock_timeout = 250"); }\n      changed +='],
  noRecheck:["consent-step",' AND ${due}`, [friendshipId])).rowCount','`, [friendshipId])).rowCount'],
  noInitial:["consent-step",'if (!await one(db, `SELECT 1 WHERE ${due}`, [friendshipId]))','if (false)'],
  noEraFilter:["era",'WHERE EXISTS (SELECT 1 FROM consent_owners WHERE friendship_id = friendships.id)',''],
  noOpsWork:["consent-step","...consentEraseList.tables.map","...consentEraseList.tables.slice(1).map"],
  extraColumn:["map",'"warmed_up_at"], "emptied"','"warmed_up_at", "new_consent"], "emptied"'],
  extraTable:["map",'  consent_ops: {','  new_consent_table: { disposition:"goes", reason:"test", emptiedBy:"consent", columns:[] },\n  consent_ops: {'],
  noGuard:["consent-step","AND NOT EXISTS (SELECT 1 FROM consent_ops o","AND TRUE OR FALSE AND NOT EXISTS (SELECT 1 FROM consent_ops o"],
}
export default {
  test:{testTimeout:15000,hookTimeout:15000},
  plugins:[{name:"s4-review",enforce:"pre",transform(code,id){
    if (id.endsWith('/safety/erase/consent-step.test.ts') && ['review','oldStart','noRecheck','noOpsWork','writers'].includes(mode)) {
      return change(code,'  it("has no caller',readFileSync(dir+"review.inc","utf8")+'\n  it("has no caller')
    }
    if(mode==='oldStart' && id.endsWith('/src/consent/era.ts')) {
      code=readFileSync(dir+"base-era.ts","utf8")
    } else {
      const v=variants[mode]
      if(!v || !id.endsWith('/src/'+(v[0]==='era'?'consent/':'safety/erase/')+v[0]+'.ts')) return
      code=change(code,v[1],v[2])
    }
    const hash=createHash("sha256").update(code).digest("hex")
    return code+'\nprocess.stdout.write("LOADED '+mode+' '+id+' '+hash+'\\n");\n'
  }}]
}
