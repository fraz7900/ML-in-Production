// Transform only the test module, leaving both the working tree and product code unchanged.
export default {
  test: { testTimeout: 60000, hookTimeout: 15000 },
  plugins: [{
    name: 't052-astra',
    enforce: 'pre',
    transform(src, id) {
      if (!id.endsWith('/src/safety/erase/s7-cases.test.ts')) return;
      const start = src.indexOf('  it.each(["AE", "ABE"])');
      const end = src.indexOf('  // §5:', start);
      const step = 'await w.advance(w.m.v + H.accountLate - 80);';
      if (start < 0 || end < start || !src.slice(start,end).includes(step)) throw Error('story changed');
      const cases = src.slice(start,end).replace(step, step + `
        const lost = await w.eyes.query("DELETE FROM messages WHERE friendship_id = $1 AND (SELECT count(*) FROM friendships f JOIN accounts a ON a.id IN (f.account_a,f.account_b) WHERE f.id = $1 AND a.status = 'suspended') = $2", [ab, suspendedCount]);
        console.log("day", w.m.v / 24, "fault", suspendedCount, "case", barred, "deleted", lost.rowCount);
      `);
      return src.slice(0,start) + 'describe.each([1,2])("fault %i", (suspendedCount) => {\n' + cases + '});\n' + `
        it.each(["valid", "wrong blocker", "wrong target", "report side effect"])("probe %s", (fault) => story(async (w) => {
          const [A,B,C] = w.everyone;
          const ab = await w.friends(A,B);
          await w.remove(B);
          await w.quiet();
          if (fault !== "valid") {
            const onReport = fault === "report side effect";
            const x = fault === "wrong blocker" ? C : A;
            const y = fault === "wrong blocker" ? B : C;
            const sql = (await w.eyes.query("SELECT format('CREATE FUNCTION sg_extra() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO blocks VALUES (%L,%L); RETURN NULL; END $$', $1::text,$2::text) AS ddl", [x.accountId,y.accountId])).rows[0].ddl;
            await w.eyes.query(sql);
            await w.eyes.query("CREATE TRIGGER sg_extra AFTER INSERT ON " + (onReport ? "reports" : "blocks") + " FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION sg_extra()");
          }
          const mark = await w.writes.mark();
          await w.probe(A,B,ab);
          const writes = await w.writes.since(mark);
          const ops = writes.map(r => r.t + " " + r.op).sort();
          console.log("fresh", ops);
          expect(ops).toEqual(["blocks INSERT","consents DELETE","consents DELETE","friendships UPDATE","reports INSERT"]);
          expect(writes.find(r => r.t === "blocks").became).toMatchObject({blocker:A.accountId,target:B.accountId});
          const repeat = await w.writes.mark();
          await w.probe(A,B,ab);
          const again = (await w.writes.since(repeat)).map(r => r.t + " " + r.op);
          console.log("repeat", again);
          expect(again.filter(op => op !== "reports INSERT")).toEqual([]);
        }), 60000);
      ` + src.slice(end);
    }
  }]
};
