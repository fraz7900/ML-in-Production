from test import *
a=(d/'o/hole.test.ts').read_text()
(d/'o/queue.test.ts').write_text(a[:a.index('test("S3')]+'''
test.each([false,true])("single page reconnect queued before stale paging, with Show more = %s",async more=>{
 const q=await search();try{
 q.enter();await press(q.s,"Browse"); // HJK, a new cursor
 q.enter();await q.a.online(); // GHJ now on the server, a one page refresh due
 expect(q.out).toHaveLength(1);
 if(more)await press(q.s,"Show more"); // from the old end M
 expect(q.out).toHaveLength(more?2:1);
 q.out[0].ok();await turn();
 if(more){q.out[1].ok();await turn()}
 for(const one of q.out)if(!one.done){one.ok();await turn()}
 console.log(q.out.map(o=>o.line),q.shown());
 expect(q.shown()).toEqual(["G","H","J"])
 }finally{q.end()}
});
''')
run("queue","last5-astra/o/queue.test")
f="screens/DiscoveryScreen.tsx"
original=(app/"src"/f).read_text()
old=sp.check_output(["git","show","de22ac49:projects/yaarian/apps/mobile/src/"+f],cwd=app,text=True)
(d/'faults.js').write_text("module.exports="+json.dumps({"before":{"file":f,"from":original,"to":old}}))
run("before","last5-astra/o/queue.test",FAULT="before")
(d/'faults.js').write_text('module.exports={}')
