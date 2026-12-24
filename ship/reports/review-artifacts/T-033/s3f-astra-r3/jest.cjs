const config = require('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-033/s3f-astra-r2/jest.cjs')
const app = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile'
const a = '/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-033/s3f-astra-r2/'
const o = '/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-033/s3f-opus-r3/'
module.exports = {...config, rootDir:__dirname, roots:[__dirname,app,a,o],
testMatch:[__dirname+'/*.test.ts',app+'/__tests__/t033-s3f-*.test.ts',a+'*.test.ts',o+'F-T-033-781.test.ts',o+'probe.test.ts'],
cacheDirectory:__dirname+'/cache'}
