const base=require("./jest.cjs");
const pattern="\\.[jt]sx?$"
base.transform[pattern]=[__dirname+"/prior-transform.cjs",base.transform[pattern][1]]
base.cacheDirectory=__dirname+"/cache-prior"
module.exports=base;
