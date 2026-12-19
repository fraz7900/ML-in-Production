from pathlib import Path
f=Path('src/backend.test.ts')
t=f.read_text().replace('    const lines: string[] = [];','    captured=child;\n    const lines: string[] = [];').replace('timeout: 20_000 }).toBeDefined();','timeout: 2500 }).toBeDefined();')
i=t.index('  async function backendProcess(')
t=t[:i]+'''  let captured: ReturnType<typeof spawn>;
  it("review split handshake",async()=>{
    let server;
    try {
      server=await backendProcess({}).catch(()=>undefined);
      if(!server){
        console.log("failed startup, child still live",captured.exitCode===null && captured.signalCode===null);
        expect(captured.exitCode!==null || captured.signalCode!==null).toBe(true);
      }
    } finally {
      if(captured && captured.exitCode===null && captured.signalCode===null) {
        const done=new Promise(resolve=>captured.once("exit",resolve));
        captured.kill("SIGKILL");
        await done;
        console.log("reviewer reaped child");
      }
    }
  },10000);
'''+t[i:]
f.write_text(t)
f=Path("src/test-sender-child.ts")
t=f.read_text()
f.write_text(t[:t.index('process.stdout.write(`LISTENING')]+'''const port=await startServer(app,0);
process.stdout.write("LIST");
await new Promise(resolve=>setTimeout(resolve,200));
process.stdout.write("ENING "+port+"\\n");
''')
