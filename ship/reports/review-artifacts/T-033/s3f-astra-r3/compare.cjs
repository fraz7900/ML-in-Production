const base = require('./jest.cjs')
const pattern = "\\.[jt]sx?$"
base.transform[pattern]=[__dirname+'/compare-transform.cjs',base.transform[pattern][1]]
base.cacheDirectory=__dirname+'/compare-'+(process.env.BASE||'33d37c8c')
module.exports=base
