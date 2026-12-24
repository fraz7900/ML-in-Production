const babel=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/node_modules/babel-jest")
const {execFileSync}=require("node:child_process")
exports.createTransformer=(opts)=>{
 const tr=babel.createTransformer(opts)
 return {...tr,process(src,path,...rest){
 const relative=path.slice("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/".length)
 if(/\/src\/(ui\/(CallLayer|ReportPanel)\.tsx|SignedInApp\.tsx|viewmodel\/callUi\.ts)$/.test(path)){
 src=execFileSync("git",["show",(process.env.BASE||"33d37c8c")+":"+relative],{encoding:"utf8"})
 }
 return tr.process(src,path,...rest)
 }}
}
