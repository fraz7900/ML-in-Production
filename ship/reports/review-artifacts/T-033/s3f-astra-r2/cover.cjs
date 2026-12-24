const base=require("./jest.cjs");
const [pattern]=Object.keys(base.transform).filter(k=>k==="\\.[jt]sx?$")
base.transform[pattern]=[__dirname+"/change.cjs",{...base.transform[pattern][1],from:"!covered()",to:"true"}]
base.cacheDirectory=__dirname+"/cache-cover"
module.exports=base;
