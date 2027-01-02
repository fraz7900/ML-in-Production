// Run at the worktree root. Only the ignored copy is changed.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve("projects/yaarian");
const scratch = __dirname + "/scratch";
const dir = scratch + "/apps/mobile/";
const test = "__tests__/unfriend.test.ts", profile="__tests__/f9ProfileLines.test.ts";
const app = "src/SignedInApp.tsx";
fs.mkdirSync(dir,{recursive:true});
if(!fs.existsSync(scratch+"/node_modules")) fs.symlinkSync(root+"/node_modules",scratch+"/node_modules","dir");
for(const f of ["package.json","App.tsx","src","test-support",test,profile])
  fs.cpSync(root+"/apps/mobile/"+f,dir+f,{recursive:true});
function edit(file,from,to) {
  const source=fs.readFileSync(dir+file,"utf8");
  if(source.split(from).length!==2) throw new Error(from);
  fs.writeFileSync(dir+file,source.replace(from,()=>to));
}
const mode = process.argv[2] || "head";
if(mode==="history") edit("src/screens/ChatScreen.tsx","setUnread(null);","");
if(mode==="conflict") edit("src/viewmodel/askedRequests.ts","conflicted.get(api)?.delete(id);\n  noteConfirmation","noteConfirmation");
if(mode==="plus") edit(app,"const asked = friendsAsked.current; // before leaveChat","const asked = friendsAsked.current + 1; // before leaveChat");
if(mode==="old") {
  edit(app,`  /** Chats that closed as gone, each with the number of the newest read of the friends then. */
  const [closedAt, setClosedAt] = useState<ReadonlyMap<Friendship["id"], number>>(new Map());
  // A removed friendship never comes back under the same id, so no read, however old, can bring it back. One whose chat
  // closed as gone comes back only with a list asked for after that.`, "  // A removed friendship never comes back under the same id, so no read, however old, can bring it back.");
  edit(app," && friendsAnsweredAt.current > (closedAt.get(item.id) ?? -1)","");
  edit(app,"beside the old one.","beside the old one\n  // in a list asked for after the words.");
  edit(app,"|| said?.text === removedText(item.friendHandle)","||\n    (said?.text === removedText(item.friendHandle) && friendsAnsweredAt.current > (said?.asked ?? 0))");
  edit(app,`    const asked = friendsAsked.current; // before leaveChat reads again
    if (chatWith !== null) setClosedAt((current) => new Map(current).set(chatWith.id, asked));
`,"");
  edit(app,"about: chatWith });","about: chatWith, asked: friendsAsked.current });");
}
if(mode==="newId") {
  edit(app,"closedAt.get(item.id)","closedAt.get(item.friend)");
  edit(app,"new Map(current).set(chatWith.id, asked)","new Map(current).set(chatWith.friend, asked)");
}
if(mode==="extra") edit(test,"  // D-649: the small points.",fs.readFileSync(__dirname+"/extra.ts","utf8"));
if(["head","old"].includes(mode)) edit(test,"  // D-649: the small points.",fs.readFileSync(__dirname+"/chat.ts","utf8"));
console.log(mode);
