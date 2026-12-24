const base=require("./jest.cjs");
const [pattern]=Object.keys(base.transform).filter(k=>k==="\\.[jt]sx?$")
base.transform[pattern]=[__dirname+"/change.cjs",{...base.transform[pattern][1],from:"{ queue }",to:"{ queue: false }"}]
base.cacheDirectory=__dirname+"/cache-queue"
module.exports=base;
