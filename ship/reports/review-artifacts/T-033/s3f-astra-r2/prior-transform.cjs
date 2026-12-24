const babel=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/node_modules/babel-jest")
const fs=require("node:fs")
exports.createTransformer=(opts)=>{
 const tr=babel.createTransformer(opts)
 return {...tr,process(src,path,...rest){
 const prev=__dirname+"/prior/"+path.split("/apps/mobile/src/")[1]
 if(fs.existsSync(prev))src=fs.readFileSync(prev,"utf8")
 return tr.process(src,path,...rest)
 }}
}
