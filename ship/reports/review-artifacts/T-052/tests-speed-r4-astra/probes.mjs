import {execFileSync} from 'node:child_process'
export default ({mode}) => ({
 test:{silent:false,reporters:['verbose'],testTimeout:15000,hookTimeout:15000},
 plugins:[{name:'astra-delta',enforce:'pre',transform(code,id){
  const path = id.split('/services/backend/src/staff/')[1]
  if (!path) return
  let s=code
  function swap(from,to) {
    const out=s.replace(from,()=>to)
    if(out===s)throw Error('no hit '+from)
    s=out
  }
  if (path==='read.ts' && ['cte','early','join'].includes(mode)){
    if(mode==='cte'){
      swap('WITH barred AS (','WITH targets AS MATERIALIZED (SELECT t.id,t.line_id FROM reports r JOIN accounts t ON t.id = r.target), barred AS (')
      swap('x.suspended_until, x.status_reason','x.suspended_until, x.status_reason, (SELECT count(*)::int FROM targets t WHERE COALESCE(t.line_id::text,t.id)=COALESCE(x.line_id::text,x.id)) AS n')

    } else if(mode==='early') {
      swap('x.suspended_until, x.status_reason', 'x.suspended_until, x.status_reason, (SELECT count(*)::int FROM reports r JOIN accounts t ON t.id=r.target WHERE t.id=x.id OR (x.line_id IS NOT NULL AND t.line_id=x.line_id)) AS n')
    } else {
      swap('x.suspended_until, x.status_reason', 'x.suspended_until, x.status_reason, count(t.id)::int AS n')
      swap("FROM accounts x WHERE x.status IN ('suspended', 'banned')),",
        "FROM accounts x LEFT JOIN (SELECT a.id, a.line_id FROM reports r JOIN accounts a ON a.id=r.target) t ON t.id=x.id OR (x.line_id IS NOT NULL AND x.line_id=t.line_id) WHERE x.status IN ('suspended', 'banned') GROUP BY x.id),")
    }
    swap(/SELECT count\(\*\)::int FROM reports r JOIN accounts t ON t.id = r.target\s+WHERE t.id = c.id OR \(c.line_id IS NOT NULL AND t.line_id = c.line_id\)/,'c.n')
    swap('const total = rows[0]?.total','console.log("ASTRA results",rows.length,rows.map(r=>r.reports).join(",")); const total = rows[0]?.total')
  }
  if(path==='rest.test.ts'){
    if(mode==='oldcounter'){
      const prev=execFileSync('git',['show','88f53c446efbec83abc02a35daa4e1631e38379e:projects/yaarian/services/backend/src/staff/rest.test.ts'],{encoding:'utf8'})
      swap(/const readByPlan = [\s\S]+?\n  };/,prev.match(/const readByPlan = [\s\S]+?;\n/)[0])
    }
    swap('rows += readByPlan','console.log("ASTRA plan", JSON.stringify(plan.rows)); rows += readByPlan')
    swap('return { result, rows };','console.log("ASTRA rows",rows); return { result, rows };')
  }
  if(path==='codes.test.ts'){
    swap('const own = new Client','const start=performance.now(); const own = new Client')
    swap('await own.end();','await own.end(); console.log("ASTRA cleanup ms",performance.now()-start);')
    swap('return Promise.reject(new Error("connection lost at commit"));','console.log("ASTRA COMMIT rejected"); return Promise.reject(new Error("connection lost at commit"));')
    swap('client.release(discard),','(console.log("ASTRA discard",discard),client.release('+(mode==='oldrelease'?'':'discard')+')),')
    swap('expect(res).toEqual({ answer: "unsure" });','console.log("ASTRA response",res.answer,"has code","code" in res); expect(res).toEqual({ answer: "unsure" });')
  }
  if(path==='codes.ts'){
    swap('wrote = true;', 'console.log("ASTRA wrote invitation and log"); wrote = true;')
    if(mode==='busy')swap('if (wrote) return { answer: "unsure" };','if (wrote) return { answer: "busy" };')
    if(mode==='leak')swap('if (wrote) return { answer: "unsure" };','if (wrote) return { answer: "unsure", code:"synthetic" };')
  }
  if(s!==code) return {code:s+'\nconsole.log("ASTRA loaded '+mode+' '+path+'")\n',map:null}
 }}]
})
