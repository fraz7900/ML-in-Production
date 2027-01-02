// Run from worktree root. Each case uses its own copy of the head's mobile sources.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve("projects/yaarian");
const mobile = root+"/apps/mobile";
const dir = __dirname+"/scratch";
const app = "src/SignedInApp.tsx", chat = "src/screens/ChatScreen.tsx", prof = "src/screens/ProfileScreen.tsx", rem = "src/viewmodel/unfriend.ts", asked="src/viewmodel/askedRequests.ts";
const test = "__tests__/unfriend.test.ts", profileTest="__tests__/f9ProfileLines.test.ts", again="__tests__/unfriendAskAgain.test.ts";
fs.mkdirSync(dir,{recursive:true});
if(!fs.existsSync(dir+"/node_modules")) fs.symlinkSync(root+"/node_modules",dir+"/node_modules","dir");
const cwd = dir+"/apps/mobile";
fs.mkdirSync(cwd,{recursive:true});
const read = f=>fs.readFileSync(cwd+"/"+f,"utf8");
const write = (f,s)=>fs.writeFileSync(cwd+"/"+f,s);
function change(f,from,to){
 const s=read(f);
 if(!s.includes(from)) throw new Error("Missing "+from);
 write(f,s.replace(from,to));
}
function copy(){
 for(const f of ["package.json","App.tsx","src","test-support",test,profileTest,again]) fs.cpSync(mobile+"/"+f,cwd+"/"+f,{recursive:true});
}
const cases = {
 "A":[test,"the lines of the history",()=>change(chat,'text={notice === historyLine ? null : notice}', 'text={historyLine ? null : notice}')],
 "A-persist":[test,"the lines of the history",()=>change(chat,"setUnread(null);","")],
 "A-count":[test,"the lines of the history",()=>change(test,'await a.type("");\n    expect(a.text().split(lost))','expect(a.sent(HISTORY).length).toBe(2);\n    expect(a.text().split(lost))')],
 "471":[test,"471:",()=>change(app,"about: chatWith, asked: friendsAsked.current","about: chatWith")],
 "491":[test,"491:",()=>change(rem,"said: false, failure: null","said: before?.said ?? false, failure: null")],
 "491-late":[test,"491:",()=>change(app,"if (back !== undefined) unmarkRemovalSaid(removalKey, back.id);","")],
 "491-new":[test,"491:",()=>change(app,"if (back !== undefined) unmarkRemovalSaid(removalKey, back.id);","if (said?.about) unmarkRemovalSaid(removalKey, said.about.id);")],
 "444":[profileTest,"444:",()=>change(prof,'rememberConflict(askedKey, profile.accountId);','')],
 "444-clear":[profileTest,"444:",()=>change(asked,'conflicted.get(api)?.delete(id);','')],
 "A-keep":[test,"the lines of the history",()=>change(chat,"if (history.error !== null) setUnread(history.error);","")],
 "A-once":[test,"the lines of the history",()=>change(chat,"notice === historyLine ? null : notice","notice")],
 "472":[test,"472:",()=>change(app,"friendsAnsweredAt.current > (said?.asked ?? 0) && //","friendsAnsweredAt.current >= (said?.asked ?? 0) && //")],
 "481":[test,"481:",()=>change(rem,"if (overAt !== undefined) change","if (overAt !== undefined && !removalsOf(key).get(id)?.running) change")],
 "492":[again,"434,",()=>change(prof,"const items = read.filter","const items = read; void read.filter")],
};
function execute(label,file,pattern,prepare){
 copy();
 prepare();
 console.log(label,file,pattern);
}
if(process.argv.length===2)copy();
 for(const label of process.argv.slice(2)) {
 if(label.startsWith("probe")) {
 const which=label.includes("profile")?profileTest:test;
 execute(label,which,"review A",()=>{
 const probes = fs.readFileSync(__dirname+"/"+(which===test?"chat":"profile")+".ts","utf8");
 if(which===test) change(test,"  // D-649: the small points.",probes);
 else write(which,read(which)+"\n"+probes);
 });
 } else execute(label,...cases[label]);
 }

