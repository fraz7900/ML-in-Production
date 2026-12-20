// Run in projects/yaarian with TREE set to the retained parity scratch tree.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const root=process.env.TREE+'/'
const {declaredBuilds}=await import(pathToFileURL(process.cwd()+'/scripts/check-installed-builds.mjs'))
const code=readFileSync('scripts/npm-signature-parity.mjs','utf8')
const after=code.slice(code.indexOf('const install = run('),code.indexOf('const text = run('))
const gate=/check-installed-builds|pendingBuilds|findBuildsThatMayHaveRun/.test(after)
const pending=JSON.parse(readFileSync(root+'node_modules/.modules.yaml')).pendingBuilds
const found=declaredBuilds(root).map(p=>p.name+'@'+p.version)
const expected=['esbuild','@parcel/watcher'].map(name=>{
 const m=JSON.parse(readFileSync(root+'node_modules/'+name+'/package.json'))
 assert.ok(m.scripts.install||m.scripts.postinstall)
 return name+'@'+m.version
})
console.log({gate,expected,found,pending})
assert.ok(gate && expected.every(p=>found.includes(p)),'hoisted install lacks a working D-072 check')
