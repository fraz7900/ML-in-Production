exports.createTransformer=({inner,options})=>{
 const babel=require("node:module").createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/package.json")(inner)
 const real=(babel.default||babel).createTransformer(options)
 return {process(src,file,cfg){
 if(process.env.DEAD_PROFILE==="checkbox" && file.endsWith("/ui/kit.tsx")){
 const marker="accessibilityState={{ checked, disabled }}"
 if(!src.includes(marker)) throw Error("missing checkbox")
 src=src.replace(marker,"accessibilityState={{ checked: false, disabled }}")
 process.stderr.write("Both checkbox states frozen for readers\n")
 }
 if(process.env.DEAD_PROFILE==="1" && file.endsWith("/ui/ReportPanel.tsx")){
 const marker="if (blockReady?.() === false) return;"
 if(!src.includes(marker)) throw Error("missing insertion point")
 src=src.replace(marker,'if (target.context === "profile") return; '+marker)
 process.stderr.write("Profile Block made inert\n")
 }
 return real.process(src,file,cfg)
 }}
}
