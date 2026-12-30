import { fileURLToPath } from 'node:url'
export default {
 root: fileURLToPath(new URL('./',import.meta.url)),
 server: { fs: {allow:[fileURLToPath(new URL('../../',import.meta.url))]} },
 test: { globals:true, include:['join.test.ts'], testTimeout:30000, hookTimeout:40000 }
}
