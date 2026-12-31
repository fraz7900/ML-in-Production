import { expect, it } from "vitest";
import { world } from "./test-s7-world.js";

it("the S7 probe accepts additional changes to the friendship", async () => {
  const w = await world(1);
  try {
    const [a,b] = w.everyone;
    await w.profile(a);
    await w.profile(b);
    const id = await w.friends(a,b,"ask_song");
    await w.remove(a);
    const start = await w.writes.mark();
    await w.eyes.query(`CREATE FUNCTION drift() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.since = OLD.since - interval '1 hour'; RETURN NEW; END $$;
      CREATE TRIGGER drift BEFORE UPDATE OF removed_at ON friendships FOR EACH ROW EXECUTE FUNCTION drift()`);
    await w.probe(b,a,id);
    const writes = (await w.writes.since(start)).filter(row => row.t === "friendships");
    expect(writes).toHaveLength(1);
    expect(writes[0].became.since).not.toBe(writes[0].was.since);
    expect(writes[0].became.removed_at).not.toBeNull();
  } finally { await w.close(); }
},60_000);
