# PR 197, F-T-041-341

At 8d424063f106b7b6abc8ce2328e4f512ae94bbb9, place the test below inside the existing "026 constraints" describe in a copy of talk-schema.test.ts. It uses the existing helpers. Run that copy with Vitest against the usual local test database. The test rolls back its own data. The executed copy in this worktree is data/astra197/talk-schema-check.test.ts.

The S2 brief excludes messages and free text from the schema. The S1 contract defines TalkRequestId as opaqueId("treq"). PostgreSQL should reject this input at the initial INSERT. The extra steps show the impact when the INSERT succeeds.

```ts
  it("F-T-041-341 refuses a message used as request id",async()=>{
    const r=request(...await pair(),{id:"call me at the cafe"});
    const c=await pool.connect();
    try {
      await c.query("BEGIN");
      const result=await outcome(insert(c,"talk_requests",r));
      if(result==="ok"){
        await c.query("UPDATE talk_requests SET status='accepted',closed_at=created_at WHERE id=$1",[r.id]);
        await insert(c,"calls",practiceCall(r,{accept_session_digest:DIGEST}));
        console.log("stored", (await c.query("SELECT talk_request_id FROM calls WHERE talk_request_id=$1",[r.id])).rows);
      }
      expect(result).toBe("23514");
    }finally{await c.query("ROLLBACK");c.release()}
  });
```
