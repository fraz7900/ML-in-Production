from pathlib import Path
f=Path("src/backend.test.ts")
t=f.read_text()
i=t.index("  // The procedure: stop")
j=t.index('  it("F-T-016-12:',i)
s=t[i:j]
s=s.replace('await server.stopAndConfirmDown();','''if (process.env.PROBE==="expiry" && !proxy.held.length) {
        await expect.poll(() => sendLockHolders(call.id), { timeout: 5000 }).toHaveLength(0);
        console.log("session gone before stop");
      }
      await server.stopAndConfirmDown();''')
s=s.replace('await forwardHeld(proxy); // drain:', '''if (process.env.PROBE!=="late") {
        await forwardHeld(proxy);
        expect(await rooms(call.id)).toBe(1);
        console.log("held request delivered before SQL, room seen");
      } // drain:''')
s=s.replace('await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);','''console.log("pre SQL", await provisioningStates(call.id), await rooms(call.id));
      if(process.env.PROBE!=="skipSQL") await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
      const check=await db.pool.query("SELECT provisioning_state FROM room_reconciliation WHERE call_id = $1",[call.id]);
      console.log("post SQL", check.rows);
      if(process.env.PROBE!=="skipSQL") expect(check.rows).toEqual([{provisioning_state:"released"}]);''')
k=s.index('await retryCleanupNow(call.id);',s.index('// drain:'))+len('await retryCleanupNow(call.id);')
s=s[:k]+'''
      if(process.env.PROBE==="late") await forwardHeld(proxy);
      console.log("final", await cleanupRows(call.id),await provisioningStates(call.id),await rooms(call.id));'''+s[k:]
t=t[:i]+s+t[j:]
t=t.replace('        child.kill("SIGKILL");\n        await exited;', '''        expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
        console.log("child healthy");
        expect(child.kill("SIGKILL")).toBe(true);
        await exited;
        expect(child.signalCode).toBe("SIGKILL");
        console.log("child exited",child.signalCode);''').replace('/health`)).rejects.toThrow();','/health`)).rejects.toThrow(); console.log("health down");')
f.write_text(t)
f=Path("src/test-sender-child.ts")
t=f.read_text().replace("const app = buildApp({",'''import {Pool} from "pg";
const pool=new Pool({connectionString:config.DATABASE_URL});
const app = buildApp({pool,''').replace('if (pause) await new Promise<never>(() => undefined);','''if (pause) {
        if(process.env.PROBE==="expiry"){
          const client=(pool as any)._clients.find((c:any)=>!pool._idle.some((i:any)=>i.client===c));
          await client.query("SET idle_session_timeout='1300ms'");
          client.connection.stream.pause();
        }
        await new Promise(resolve=>setTimeout(resolve,5000));
      }''')
f.write_text(t)
