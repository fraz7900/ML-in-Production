import {execFileSync} from 'node:child_process'
const base = '92439e08e825c68b55fb8ca9a276933ed88931bf'
export default ({mode}) => ({
  test:{silent:false,reporters:['verbose'],testTimeout:15000,hookTimeout:15000},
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
    if (path==='staff/read.ts' && mode!=='clean') {
      swap('WITH barred AS (','WITH targets AS MATERIALIZED (SELECT t.id,t.line_id FROM reports r JOIN accounts t ON t.id = r.target), barred AS (')
      swap('x.suspended_until, x.status_reason','x.suspended_until, x.status_reason, (SELECT count(*)::int FROM targets t WHERE COALESCE(t.line_id::text,t.id)=COALESCE(x.line_id::text,x.id)) AS n')
      swap(/SELECT count\(\*\)::int FROM reports r JOIN accounts t ON t.id = r.target\s+WHERE t.id = c.id OR \(c.line_id IS NOT NULL AND t.line_id = c.line_id\)/,'c.n')
      swap('const total = rows[0]?.total','console.log("ASTRA reports before paging",rows[0]?.reports); const total = rows[0]?.total')
    }
    if(path==='staff/rest.test.ts' && !mode.startsWith("base")){
      swap('rows += readByPlan','console.log("ASTRA plan", JSON.stringify(plan.rows)); rows += readByPlan')
      swap('expect(rows).toBeGreaterThan','console.log("ASTRA rows",rows); expect(rows).toBeGreaterThan')
    }
    if(path==='staff/rest.test.ts' && ['clean','fixed'].includes(mode)) swap('node["Relation Name"] === undefined ?', 'node["Relation Name"] === undefined && node["Node Type"] !== "CTE Scan" ?')
    if(s!==code){ console.log('ASTRA transform',mode,path);return {code:s,map:null} }
  }}]
})
