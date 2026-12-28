import {fileURLToPath} from 'node:url'
const dir=fileURLToPath(new URL('.',import.meta.url))
export default {resolve:{alias:{vitest:process.cwd()+'/../../node_modules/vitest/dist/index.js'}},test:{dir,include:['probe.test.ts'],testTimeout:30000,hookTimeout:45000}}
