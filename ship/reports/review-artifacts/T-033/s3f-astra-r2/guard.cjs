const base=require("./jest.cjs");
const [pattern]=Object.keys(base.transform).filter(k=>k==="\\.[jt]sx?$")
base.transform[pattern]=[__dirname+"/change.cjs",{...base.transform[pattern][1],from:"if (unsent !== null && unsent !== keyOf(request)) return;",to:""}]
base.cacheDirectory=__dirname+"/cache-guard"
module.exports=base;
