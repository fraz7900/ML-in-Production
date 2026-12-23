const path = require("node:path");
const {execFileSync} = require("node:child_process");
const app = path.resolve(__dirname,"../../projects/yaarian/apps/mobile");
for(const mode of ["app-release","app-dev"]){
 const list=JSON.parse(execFileSync(process.execPath,[path.join(app,"test-support/buildReleaseBundle.cjs"),mode],{cwd:app,timeout:55000,maxBuffer:8388608,env:{...process.env,TMPDIR:__dirname,NODE_ENV:"development",BABEL_ENV:"development",EXPO_PUBLIC_CALL_HARNESS:"1",EXPO_PUBLIC_APP_ENV:"development"}})).map(p=>path.relative(app,p));
 console.log(mode,list.length,list.includes("App.tsx"),list.filter(p=>p.startsWith("dev/")));
}
