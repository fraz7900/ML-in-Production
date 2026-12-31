"""Prepare independent test-only copies. Run once from the worktree root."""
from pathlib import Path
from shutil import copytree, copyfile, ignore_patterns

root = Path(__file__).resolve().parent
base = Path("projects/yaarian/services/backend")
copy = root / base
copy.mkdir(parents=True, exist_ok=False)
for name in ["src", "migrations", "test-fixtures"]:
    copytree(base/name, copy/name, ignore=ignore_patterns("waiting-*.test.ts"))
for name in ["package.json", "vitest.config.ts", "tsconfig.json"]:
    copyfile(base/name, copy/name)
for folder in [base, base.parents[1]]:
    (root/folder/"node_modules").symlink_to((folder/"node_modules").resolve(), target_is_directory=True)

safety = copy / "src/safety"
erase = safety / "erase"
model = (erase/"s7-model.test.ts").read_text()
world = (erase/"test-s7-world.ts").read_text()

def replace(source, old, new):
    assert source.count(old) == 1, old
    return source.replace(old, new)

def variant(name, helper):
    (erase/f"world-{name}.ts").write_text(helper)
    (erase/f"model-{name}.test.ts").write_text(
        replace(model, 'from "./test-s7-world.js"', f'from "./world-{name}.js"'))

def triggered(name, event, statement):
    before = "  const writes = await journal(eyes);"
    trigger = f"""
  await eyes.query(`CREATE FUNCTION extra_write() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      {statement}
      RETURN NEW;
    END $$;
    CREATE TRIGGER extra_write {event} FOR EACH ROW EXECUTE FUNCTION extra_write()`);
"""
    variant(name, replace(world, before, before + trigger))

closed = """SELECT f.id FROM friendships f JOIN accounts a ON a.id=NEW.target
    WHERE a.closed_at IS NOT NULL AND f.removed_at IS NULL
    AND f.account_a=least(NEW.blocker,NEW.target) AND f.account_b=greatest(NEW.blocker,NEW.target)"""
triggered("block-since", "AFTER INSERT ON blocks",
          f"UPDATE friendships SET since=since-interval '1 hour' WHERE id IN ({closed});")
triggered("block-message", "AFTER INSERT ON blocks",
          f"UPDATE messages SET text='wrong' WHERE id=(SELECT id FROM messages WHERE friendship_id IN ({closed}) ORDER BY id LIMIT 1);")
triggered("delete-since", "BEFORE UPDATE OF removed_at ON friendships", """
      IF OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM accounts WHERE id IN (NEW.account_a, NEW.account_b) AND closed_at IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM blocks WHERE least(blocker,target)=NEW.account_a AND greatest(blocker,target)=NEW.account_b)
      THEN NEW.since := OLD.since - interval '1 hour'; END IF;""")

for value, order in enumerate(["block", "removal"]):
    variant(order + "-only", replace(world, "unmarked++ % 2", str(value)))

# Keep the counter alternating, but make the actual calls always go in one order.
for order, action in [("block", ""), ("removal", "acts.reverse();")]:
    forced = replace(world, "if (removalFirst) acts.reverse();", action)
    marker = "      await what();"
    trace = """
      if (table !== "reports") {
        const real = await eyes.query("SELECT removed_at FROM friendships WHERE id=$1",[f]);
        if (real.rows[0]?.removed_at === null) console.log("unmarked", name(me), name(other), table);
      }
"""
    variant(order + "-actual", replace(forced, marker, trace+marker))

privacy = (safety/"unfriend-privacy.test.ts").read_text()
for number, name, status, body in [
    (1, "messages", 404, '{"error":"missing"}'),
    (3, "v1", 200, '{"friendshipId":"F","enabled":false,"mutual":false,"warmedUp":false}'),
    (12, "confirm", 200, '{}'),
    (14, "create", 409, '{"error":"conflict"}'),
    (15, "get", 404, '{"error":"not_found"}'),
    (16, "accept", 409, '{"error":"not_accepted"}'),
    (17, "decline", 200, '{}'),
    (18, "cancel", 409, '{"error":"conflict"}'),
    (19, "end", 204, ''),
    (20, "token", 403, '{"error":"blocked"}'),
]:
    # Count from the list at zero. Replace one actual reply in both worlds before normalization.
    source = replace(privacy, "    const told =", "    let index = 0;\n    const told =")
    code = f"""        const original = await one();
        const change = index++ === {number};
        if (change) console.log("{name}", original.statusCode, "to", {status});
        const reply = change ? {{statusCode:{status}, body:'{body}'}} : original;"""
    source = replace(source, "        const reply = await one();", code)
    (safety/f"privacy-{name}.test.ts").write_text(source)
