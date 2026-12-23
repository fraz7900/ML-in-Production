#!/bin/bash
# Run from repo root after npm ci --ignore-scripts and npm run build:shared.
set -eu
cd projects/yaarian/packages/shared
for mutation in field strict string offset control guarded; do
  echo "Mutation $mutation"
  node --input-type=module - "$mutation" <<'JS' || echo "Exit $?"
import { startVitest } from 'vitest/node'
const mode = process.argv[2]
let applied = 0
const plugin = {
  name: 'renewal-mutation', enforce: 'pre',
  transform(code,id) {
    if (['control','guarded'].includes(mode) && id.endsWith('/packages/shared/src/contracts.test.ts')) {
      const updated = code.replace('[sessionToken, "", 0, null,', '[sessionToken, "", 0, null, "2026-12-25T12:00:00+02:00",')
      if (updated === code) throw Error('Test change failed')
      console.log('Added offset case')
      return {code: updated, map:null}
    }
    if (mode === 'control') return
    if (!id.endsWith('/packages/shared/src/auth.ts')) return
    const changed = code.replace(/export const RenewSessionResponse = z\.strictObject\(\{[^]*?expiresAt: UtcTimestamp,/, block => ({
      field: block.replace('expiresAt:', 'extra: z.string().optional(), expiresAt:'),
      strict: block.replace('z.strictObject','z.object'),
      string: block.replace('UtcTimestamp','z.string()'),
      offset: block.replace('UtcTimestamp','z.union([UtcTimestamp, z.iso.datetime({ offset: true })])')
    })[mode === 'guarded' ? 'offset' : mode])
    if (code === changed) throw Error('Mutation failed')
    applied++
    return {code: changed, map: null}
  }
}
const ctx = await startVitest('test',[],{watch:false,run:true,experimental:{fsModuleCache:false}},{plugins:[plugin],cacheDir:process.cwd()+'/../../../../data/pr179-cache-'+mode+'-'+process.pid})
await ctx.close()
console.log('Applied',applied)
if (mode !== 'control' && !applied) process.exitCode = 2
JS
done
