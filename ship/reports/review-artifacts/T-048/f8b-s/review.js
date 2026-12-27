const fs = require("fs"), path=require("path");
const {execFileSync}=require("child_process");
const {createRequire}=require("module");
const app=path.resolve(__dirname,"../../projects/yaarian/apps/mobile");
const fromApp=createRequire(app+"/package.json");
const mode=process.env.MODE||"clean";
const mutations=require("./plants");
module.exports.createTransformer=({inner,options})=>{
 const lib=fromApp(inner);
 const babel=(lib.default??lib).createTransformer(options);
 return {...babel, process(code,file,rest){
   const relative=path.relative(app,file);
   if(relative==="__tests__/f9ProfileLines.test.ts" && process.env.EXTEND) code+=fs.readFileSync(__dirname+"/profile.ts","utf8");
   if(relative==="__tests__/f8bReportWords.test.ts" && process.env.EXTEND) code+=fs.readFileSync(__dirname+"/report.ts","utf8");
   const stamp=(msg)=>'require("node:fs").appendFileSync('+JSON.stringify(__dirname+"/trace.log")+','+JSON.stringify(mode+" "+relative+" "+msg+"\n")+');';
   if(["964d5afd","31510086"].includes(mode)&&/^src\/(screens\/ProfileScreen.tsx|ui\/ReportPanel.tsx|viewmodel\/(askedRequests|safetyOutbox).ts)$/.test(relative)){
    code=fs.readFileSync(__dirname+"/"+mode+"-"+path.basename(file),"utf8")+"\n"+stamp("loaded");
   }
   const plant=mutations[mode];
   if(plant&&relative.endsWith("/"+plant[0])){
     if(code.split(plant[1]).length!==2)throw Error("bad match "+mode);
     code=code.replace(plant[1],plant[2].replace("@",stamp("executed")))+"\n"+stamp("loaded");
   }
   return babel.process(code,file,rest)
 }};
};
