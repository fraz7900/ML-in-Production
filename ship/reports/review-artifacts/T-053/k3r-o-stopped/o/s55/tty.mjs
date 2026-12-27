import {execFileSync} from "node:child_process";
import {writeFileSync} from "node:fs";
const socket=process.cwd()+"/data/k3r2s/z.sock";
const tm=(...args)=>execFileSync("tmux",["-S",socket,"-f","/dev/null",...args],{encoding:"utf8"});
const pause=()=>new Promise(resolve=>setTimeout(resolve,450));
const pane=()=>tm("capture-pane","-p","-S","-","-t","s");
const send=(...args)=>tm("send-keys","-t","s",...args);
if(process.argv[2]==="app"){
 const {openTerminal}=await import("../../../../projects/yaarian/services/backend/src/staff/terminal.ts");
 const term=openTerminal(process.stdin,process.stdout);
 term.print(["REPORTTEXT"]);await term.ask("choose> ");
 term.print(["HANDLE"]);await term.ask("Type suspend: ");
 term.clear();term.close();
}else{
 tm("new-session","-d","-s","s","-x","80","-y","24","bash","--norc","--noprofile");
 send("node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/tty.mjs app","Enter");
 await pause();await pause();
 const before=pane();send("C-z");await pause();const after=pane();send("fg","Enter");await pause();const resume=pane();
 send("s","Enter");await pause();send("C-z");await pause();tm("resize-window","-x","18","-t","s");send("fg","Enter");await pause();const narrow=pane();
 send("no","Enter");await pause();send("exit","Enter");
 const result={before,after,resume,narrow};writeFileSync("data/k3r2s/tty.log",JSON.stringify(result));console.log(result);
}
