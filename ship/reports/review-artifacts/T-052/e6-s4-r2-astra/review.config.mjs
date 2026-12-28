import { readFileSync } from 'node:fs'
const mode = process.env.S4_CASE
const faults = {
  'skip-partial': ['if (await one(db, `SELECT 1 FROM friendships f', 'if (!changed && await one(db, `SELECT 1 FROM friendships f'],
  'wrong-pair': ['consent_erase_row.friendship_id =', 'consent_erase_row.friendship_id <>'],
  'one-edge': [' AND $2 = ANY(pg_blocking_pids($3))', ' AND $3::int IS NOT NULL']
}
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{ name: 's4-review', enforce: 'pre', transform(code,id) {
    const testFile = id.endsWith('/safety/erase/consent-step.test.ts')
    if (testFile) {
      const at = '  it("has no caller'
      if (!code.includes(at)) throw Error('missing test anchor')
      code = code.replace(at, () => readFileSync('../../../../data/t052-s4-a2/probes.inc','utf8') + '\n' + at)
    }
    if (!id.endsWith('/safety/erase/consent-step.ts') && !testFile) return
    if (mode !== 'control' && testFile === (mode === 'one-edge')) {
      const [from,to] = faults[mode]
      if (code.split(from).length !== 2) throw Error('fault anchor missing')
      code = code.replace(from,()=>to)
      code += '\nconsole.log("LOADED fault '+mode+'")\n'
    } else if (testFile) code += '\nconsole.log("LOADED probes")\n'
    return code
  }}]
}
