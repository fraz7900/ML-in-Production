import { fileURLToPath } from 'node:url'
const here = path => fileURLToPath(new URL(path,import.meta.url))
export default {root:here('.'),resolve:{alias:{'@src':here('../../projects/yaarian/services/backend/src'),vitest:here('../../projects/yaarian/node_modules/vitest/dist/index.js'),'@yaarian/shared':here('../../projects/yaarian/packages/shared/dist/index.js')}}, test:{testTimeout:15000,hookTimeout:15000}}
