from run import *
src=(be/'src/index-shutdown.test.ts').read_text()
def exercise(name,pattern,edits):
 modified=src
 for a,b in edits:
  assert modified.count(a)==1
  modified=modified.replace(a,b)
 fault(name,i,src,modified,i,pattern)
def mark(expression):
 return 'proofOfLoad('+json.dumps(str(proof))+',('+expression+')+"\\n");'
try:
 exercise('traffic','falls silent',[
 ('heldBack += 1;', '{ heldBack += 1; '+mark('JSON.stringify({direction:to===far?"toDB":"fromDB",type:chunk[0],size:chunk.length})')+' }')])
 exercise('onlyTerminate','falls silent',[
 ('if (!hole) to.write(chunk);','if (!hole || to!==far || chunk[0]!==88 || chunk.length!==5) to.write(chunk);'),
 ('heldBack += 1;', '{ heldBack += 1; '+mark('"held only PG Terminate"')+' }')])
 exercise('cleanupError','healthy SIGTERM',[
 ('await writeFile(preloadPath, preload);','await writeFile(preloadPath, preload); throw new Error("first failure while writing");'),
 ('await unlink(preloadPath).catch', 'await unlink(preloadPath).then(()=>{ throw new Error("second failure while unlinking"); }).catch'),
 ('await rmdir(folder).catch','await rmdir(folder).then(()=>{'+mark('"folder removed"')+'}).catch')])
 exercise('killError','falls silent',[
 ('port: addr.port,','port: addr.port, listening: () => server.listening,'),
 ('proxy.silence();','const killReal=child.kill.bind(child); child.kill=()=>{throw new Error("kill failed");}; throw new Error("setup failed");'),
 ('let child: ChildProcess','let killReal: any; let child: ChildProcess'),
 ('const killReal=child.kill','killReal=child.kill'),
 ('await cleanUp();','try {await cleanUp();} finally { '+mark('JSON.stringify({proxyListening:proxy?.listening(),childAlive:child?.exitCode===null && child?.signalCode===null})')+' killReal?.("SIGKILL"); proxy?.end(); await childClosed; '+mark('JSON.stringify({afterRescue:proxy?.listening(),closed:child?.signalCode})')+' }')])
finally:
 js('dropExtra',admin+"""url.pathname='/yaarian_j3is_test';const p=new Pool({connectionString:url.href});
 try{console.log('remaining schemas',(await p.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows)}finally{await p.end()}
 try{console.log((await admin.query("DROP DATABASE yaarian_j3is_test")).command)}finally{await admin.end()}""").check_returncode()
