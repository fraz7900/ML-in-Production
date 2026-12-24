const babel=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/node_modules/babel-jest")
exports.createTransformer=({from,to,...opts})=>{
 const tr=babel.createTransformer(opts)
 return {...tr,process(src,path,...rest){
 if(path.endsWith("/ui/ReportPanel.tsx")){
 if(!src.includes(from))throw Error("missing fault site")
 src=src.replace(from,to)
 }
 return tr.process(src,path,...rest)
 }}
}
