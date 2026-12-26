const path = require("path")
const root = path.resolve(__dirname,"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian")
const app = path.join(root,"apps/mobile")
const preset = require(root+"/node_modules/jest-expo/jest-preset.js")
module.exports={...preset,rootDir:app,roots:[app,__dirname],cacheDirectory:__dirname+"/cache",testTimeout:20000,
 modulePaths:[app+"/node_modules",root+"/node_modules"],
 moduleNameMapper:{...preset.moduleNameMapper}}
if(process.env.DEAD_PROFILE){
 module.exports.cacheDirectory=__dirname+"/mutant"+process.env.DEAD_PROFILE
 for(const [key,entry] of Object.entries(preset.transform)){
 const [inner,options]=Array.isArray(entry)?entry:[entry,{}]
 if(inner.includes("babel-jest")) module.exports.transform[key]=[__dirname+"/fault.js",{inner,options}]
 }
}
for(const name of ["react","react-reconciler"]){
 const base=(name==="react"?app:root)+"/node_modules/"+name
 module.exports.moduleNameMapper["^"+name+"$"]=base
 module.exports.moduleNameMapper["^"+name+"/(.*)$"]=base+"/$1"
}
