export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: "dressfix-s",
    enforce: "pre",
    transform(source, id) {
      if (process.env.CASE === "late" && id.endsWith("/src/friends.ts")) {
        const predicate = '(!friendCallsEnabled && body.introPromptId === "voice_later")';
        const last = '    throw new HttpError(409, "conflict");\n  }\n}\n\n// The plain-read precheck of a request action';
        if ([predicate, last].some(s => source.split(s).length !== 2)) throw Error("source drift");
        return source.replace(predicate + " ||", "false ||")
          .replace(last, last.replace("\n}", '\n  if (' + predicate + ') { process.stderr.write("S-LATE-EXECUTED\\n"); throw new HttpError(400, "invalid_request"); }\n}'));
      }
      if (process.env.CASE === "terminal" && id.endsWith("/src/voice-question-off.test.ts")) {
        return source.replace(/\}\);\s*$/, `
          it("README 78 terminal call", async () => {
            const on = start(true);
            const [a, b] = await on.users(2);
            const friendshipId = await on.callEnabled(a,b);
            const ring = await on.send(on.role("setup"), "POST", "/v1/calls", a, { friendshipId });
            expect(ring.statusCode).toBe(201);
            const callId = ring.json().id;
            await on.finish();
            const off = start(false);
            const act = (user,action) => off.send(off.role("setup"),"POST","/v1/calls/"+callId+"/actions",user,{callId,action});
            const first = await act(b,"accept");
            expect([first.statusCode,first.json().error]).toEqual([409,"not_accepted"]);
            expect((await act(a,"cancel")).statusCode).toBe(200);
            const state = (await suite.pool.query("SELECT state FROM calls WHERE id=$1",[callId])).rows[0].state;
            expect(state).toBe("cancelled");
            const again = await act(b,"accept");
            console.log(state,again.statusCode,again.json().error);
            expect([again.statusCode,again.json().error]).toEqual([409,"not_accepted"]);
          });
        });`);
      }
    }
  }]
};
