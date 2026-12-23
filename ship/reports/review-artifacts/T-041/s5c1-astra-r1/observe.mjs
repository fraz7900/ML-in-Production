// Vitest --config .../observe.mjs. No edits on disk. Observe the actual winners of three practice races.
export default {plugins:[{name:'observe',enforce:'pre',transform(code,id){
 if(id.endsWith('/calls-end-races.test.ts')){
  return code.replace('await after();',`
    const result = (await pool.query("SELECT state, end_kind FROM calls WHERE id=$1", [call.id])).rows[0];
    const key = result.end_kind ?? result.state;
    counts[key] = (counts[key] ?? 0)+1;
    await after();`).replace('const made: TestCall[] = [];','const counts = {}; const made: TestCall[] = [];')
   .replace('const ends = () =>', 'expect(Object.keys(counts).length,JSON.stringify(counts)).toBeGreaterThan(1); console.log(setup.name,other.name, counts); const ends = () =>');
 }
}}]}
