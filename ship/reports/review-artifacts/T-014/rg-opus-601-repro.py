import sys

p = sys.argv[1]
s = open(p).read()
anchor = '  describe("A4 privacy", () => {\n'
test = '''  describe("rg-opus-601 reproduction", () => {
    const denied = { status: 403, body: { error: "not_accepted" } };
    it("refuses the losing session with the generic not_accepted even when the accepted call is no longer eligible", async () => {
      const { s1, s2, friendshipId, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await db.pool.query("DELETE FROM consents WHERE friendship_id = $1", [friendshipId]);
      const winner = await mint(s1, callId);
      console.log("rg-opus-601 winner", winner.status, JSON.stringify(winner.body));
      const loser = await mint(s2, callId);
      console.log("rg-opus-601 loser", loser.status, JSON.stringify(loser.body));
      expect({ status: loser.status, body: loser.body }).toEqual(denied);
    });
  });

'''
assert anchor in s
open(p, "w").write(s.replace(anchor, test + anchor, 1))
