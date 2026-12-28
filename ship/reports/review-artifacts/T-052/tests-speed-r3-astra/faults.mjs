import {execFileSync} from 'node:child_process'
const base = '92439e08e825c68b55fb8ca9a276933ed88931bf'
export default ({mode}) => ({
  test:{testTimeout:15000,hookTimeout:15000},
  plugins:[{name:'astra-probes',enforce:'pre',transform(code,id){
    const path = id.split('/services/backend/src/')[1]
    if (!path || !path.endsWith('.ts')) return
    let s = code
    if (mode.startsWith('base') && (path.endsWith('.test.ts') || path==='test-call-ends.ts')) {
      s=execFileSync('git',['show',base+':projects/yaarian/services/backend/src/'+path],{encoding:'utf8'})
    }
    function swap(from,to) {
      const out=s.replace(from,()=>to)
      if(out===s)throw Error('no hit '+from)
      s=out
    }
    if(path.endsWith('.test.ts')) s+=' \nconsole.log("ASTRA loaded '+mode+' '+path+'")\n'
    if (path==='staff/read.ts') {
      swap('WITH barred AS (','WITH targets AS MATERIALIZED (SELECT t.id,t.line_id FROM reports r JOIN accounts t ON t.id = r.target), barred AS (')
      swap('x.suspended_until, x.status_reason','x.suspended_until, x.status_reason, (SELECT count(*)::int FROM targets t WHERE COALESCE(t.line_id::text,t.id)=COALESCE(x.line_id::text,x.id)) AS n')
      swap(/SELECT count\(\*\)::int FROM reports r JOIN accounts t ON t.id = r.target\s+WHERE t.id = c.id OR \(c.line_id IS NOT NULL AND t.line_id = c.line_id\)/,'c.n')
      swap('const total = rows[0]?.total','console.log("ASTRA reports before paging",rows[0]?.reports); const total = rows[0]?.total')
    }
    if(path==='staff/rest.test.ts' && !mode.startsWith("base")){
      swap('rows += readByPlan','console.log("ASTRA plan", JSON.stringify(plan.rows)); rows += readByPlan')
      swap('expect(rows).toBeGreaterThan','console.log("ASTRA rows",rows); expect(rows).toBeGreaterThan')
    }
    if(path==='staff/codes.ts') swap('ORDER BY lock_seq DESC LIMIT 1','ORDER BY lock_seq ASC LIMIT 1 /* ASTRA oldest */')
    if(path==='admission.ts') swap('const close = () => abort.abort();','const close = () => { if (!scope.finished) {console.log("ASTRA premature abort release"); void scope.slot?.then(release=>release())}; abort.abort() };')
    if(path==='db.ts') swap('await db.query(await readFile(new URL(file, directory), "utf8"));',
      'const sqlText=await readFile(new URL(file, directory), "utf8"); if(file.startsWith("018_")) console.log("ASTRA B revision from A"); await db.query(file.startsWith("018_")?sqlText.replace("f.consent_confirmed_revision_b","f.consent_confirmed_revision_a").replace("f.consent_confirmed_value_b","f.consent_confirmed_value_a"):sqlText);')
    if(path==='staff/decide.ts') swap('if (wrote) return { answer: "unsure" };',
       'if (wrote) {console.log("ASTRA wrote, timeout mislabeled"); return { answer: "busy" };}')
    if(path==='delivery.ts') {
      swap('const eventId = newOpaqueId("evt");',
        'if(body.type==="call.ringing") this.lastRing=body; if(body.type==="call.declined"){console.log("ASTRA wrong end"); body={...body,type:"call.cancelled"}} else if(body.type==="call.cancelled" && this.lastRing){ console.log("ASTRA stale ring"); const stale=this.lastRing; setTimeout(()=>this.event(accounts,stale),400) } const eventId = newOpaqueId("evt");')
      swap('await send(serialize, authorize, ring, meta);','{await send(serialize, authorize, ring, meta); if(body.type==="call.ended"){ console.log("ASTRA second end"); setTimeout(()=>send(serialize,authorize,ring,meta),500) }}')
    }
    if (path==='consent/v3.ts') swap('const state = await ownState(db, services, request);',
      'console.log("ASTRA lock both sides"); await db.query("SELECT 1 FROM consent_owners WHERE friendship_id=$1 FOR SHARE",[request.scope.friendshipId]); const state = await ownState(db, services, request);')
    if(path==='build.test.ts') swap('const files = await readdir(join(backend, "dist"), { recursive: true });',
      'const files = await readdir(join(backend, "dist"), { recursive: true }); console.log("ASTRA build output fixture"); files.push("staff/test-decide-command.js");')
    if(s!==code){ console.log('ASTRA transform',mode,path);return {code:s,map:null} }
  }}]
})
