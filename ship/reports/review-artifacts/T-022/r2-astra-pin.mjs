// Run from projects/yaarian, Node 24. Read-only archive comparison. No tool install.
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const {parsePackageManager,checkTarball,tarballUrl}=await import(pathToFileURL(process.cwd()+'/scripts/install-pinned-pnpm.mjs'))
const pin=parsePackageManager(JSON.parse(readFileSync('package.json')).packageManager)
const res=await fetch(tarballUrl(pin.version))
assert.ok(res.ok)
const bytes=Buffer.from(await res.arrayBuffer())
assert.deepEqual(checkTarball(bytes,pin),[])
assert.equal(checkTarball(bytes.subarray(1),pin).length,1)
console.log('archive verified',pin.version,pin.sha512Hex,'truncation rejected')
for(const file of ['bin/pnpm.mjs','dist/pnpm.mjs','package.json']){
 const content=execFileSync('tar',['-xzOf','-','package/'+file],{input:bytes,maxBuffer:64*1024*1024})
 assert.ok(content.equals(readFileSync(process.env.COREPACK_HOME+'/v1/pnpm/'+pin.version+'/'+file)))
 console.log('cache equals archive',file)
}
const pkg=JSON.parse(readFileSync(process.env.COREPACK_HOME+'/v1/pnpm/'+pin.version+'/package.json'))
console.log('runtime dependencies',Object.keys(pkg.dependencies??{}).length,'optional',Object.keys(pkg.optionalDependencies??{}).length)

